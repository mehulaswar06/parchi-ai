// DISABLED (2026-12-13, product decision): ElevenLabs conversational AI integration is commented out, not deleted.
// Nothing here runs or is routed. To restore, remove the leading "// " from each line below and the `export {};`.
// The Twilio PIN IVR, ElevenLabs prompt voices and approved-audio TTS do not depend on this file.
export {};

// import "server-only";
// import { randomBytes } from "node:crypto";
// import { accessCodeSecret } from "../confirm";
// import { createCall, getStartContext, logEvent, setCallSid, transition } from "../db/calls";
// import { getCallConfig } from "./config";
// import { signConversationTool } from "./conversation";
// import { pinFailures, pinMatchesCall } from "./pin";
//
// /**
//  * End-to-end ElevenLabs telephone calls (separate from the Twilio press-1 IVR). ElevenLabs places the call from the
//  * Twilio number imported into ElevenLabs. Parchi checks consent, allow-list and the current approved revision before
//  * asking ElevenLabs to call, and gives the agent NO prescription content up front: the agent must first collect the
//  * patient's spoken 6-digit prescription PIN and verify it through the `parchi_call` tool (`verify_pin`). Only a call
//  * whose PIN matched its own current revision becomes "confirmed", and every other tool action requires that state.
//  */
// export const PIN_MAX_ATTEMPTS = 3;
//
// const toolSecret = () => process.env.PARCHI_CONVERSATION_TOOL_SECRET || "";
// export function agentCallEnabled() {
//   return process.env.PARCHI_ENABLE_AGENT_CALLS === "true"
//     && !!process.env.ELEVENLABS_API_KEY && !!process.env.ELEVENLABS_AGENT_ID && !!process.env.ELEVENLABS_PHONE_NUMBER_ID
//     && !!process.env.ELEVENLABS_WEBHOOK_SECRET && toolSecret().length >= 32 && !!accessCodeSecret();
// }
//
// /** Spoken before verification: AI disclosure, nothing about health, medicines, a doctor, a prescription or a name. */
// export const AGENT_FIRST_MESSAGE = {
//   hi: "नमस्ते, मैं एक ए आई सहायक बोल रही हूँ। यह एक स्वचालित कॉल है। आगे बढ़ने के लिए कृपया अपना 6 अंकों का कोड बोलिए।",
//   mr: "नमस्कार, मी एक ए आय सहाय्यक बोलत आहे. हा एक स्वयंचलित कॉल आहे. पुढे जाण्यासाठी कृपया तुमचा 6 अंकी कोड सांगा.",
// } as const;
//
// export const PIN_AGENT_PROMPT = `You are Parchi, an AI telephone assistant for a doctor's clinic, on a synthetic demo prescription call. Speak in {{preferred_language}} (Hindi or Marathi) and switch to Hindi, Marathi or English if the person asks.
//
// STEP 1 — VERIFY THE CODE. Until the parchi_call tool returns verified=true, you must not mention health, medicines, doses, a doctor, a prescription, a clinic visit or the person's name, and you must not answer questions about them. Ask the person to say their 6-digit code. Convert the spoken digits (in any language) to six numerals and call parchi_call with action "verify_pin" and pin set to those six digits. Never guess, complete, repeat back or hint at a code. If verified is false and attemptsLeft is above 0, say the code did not match and ask once more. If attemptsLeft is 0 or the tool fails, apologise briefly, say they can contact their clinic, and end the call.
//
// STEP 2 — ONLY AFTER verified=true. Call parchi_call with action "instructions" and read the returned doctor-approved instructions exactly. They are the only medical content you may communicate. Do not diagnose, prescribe, suggest medicines, change a dose, infer missing details or give other medical advice. For repetition use action "repeat" (optionally with medicineId) and repeat only the approved text. For help or a doctor callback use action "assistance" or "callback" with a short concern, and say it was recorded only if the tool succeeds. Do not promise a callback time. To record whether a dose was taken, first get current dose references with action "doses", and call "medication_response" (doseEventId, response "taken" or "not_taken") only after the person explicitly says so for that specific dose. A connected or completed call is never evidence of taking a medicine. If the person describes potentially urgent symptoms, tell them to seek immediate local medical help rather than wait for a callback. Allow interruptions and answer briefly. Never speak the call reference, tool token, code or internal IDs.`;
//
// export type AgentStartResult =
//   | { ok: true; key: string }
//   | { ok: false; status: number; code: string; message: string };
//
// export async function startAgentCall(prescriptionId: string): Promise<AgentStartResult> {
//   if (!agentCallEnabled()) return { ok: false, status: 503, code: "disabled", message: "ElevenLabs calls are not enabled on this server." };
//   const ctx = await getStartContext(prescriptionId);
//   if (!ctx) return { ok: false, status: 404, code: "not_found", message: "Prescription not found. Confirm it first." };
//   if (ctx.status !== "confirmed" || !ctx.currentRevisionId) return { ok: false, status: 409, code: "not_confirmed", message: "Only a confirmed prescription can be called about." };
//   if (!ctx.consent) return { ok: false, status: 403, code: "no_consent", message: "The patient has not consented to receive calls." };
//   let to = ctx.phone.replace(/\D/g, "");
//   if (to.length === 10) to = `91${to}`;
//   if (!getCallConfig().allowed.includes(to)) return { ok: false, status: 403, code: "not_allowed", message: "This number is not on the demo allow-list." };
//   const lang = ctx.language === "mr" ? "mr" : "hi";
//
//   const key = randomBytes(12).toString("base64url");
//   await createCall({ key, prescriptionId, to, started: { kind: "prescription", direction: "outgoing", channel: "elevenlabs", doctorId: "demo-doctor", revisionId: ctx.currentRevisionId, language: lang } });
//   const res = await fetch("https://api.elevenlabs.io/v1/convai/twilio/outbound-call", {
//     method: "POST",
//     headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "content-type": "application/json" },
//     body: JSON.stringify({
//       agent_id: process.env.ELEVENLABS_AGENT_ID,
//       agent_phone_number_id: process.env.ELEVENLABS_PHONE_NUMBER_ID,
//       to_number: `+${to}`,
//       conversation_initiation_client_data: {
//         conversation_config_override: { agent: { prompt: { prompt: PIN_AGENT_PROMPT }, first_message: AGENT_FIRST_MESSAGE[lang], language: lang } },
//         // No prescription content here: instructions are released by the tool only after the PIN is verified.
//         dynamic_variables: { parchi_call_ref: key, secret__parchi_tool_token: signConversationTool(key), preferred_language: lang },
//       },
//     }),
//     signal: AbortSignal.timeout(15_000),
//   }).catch((e: Error) => e);
//   if (res instanceof Error || !res.ok) {
//     await transition(key, ["queued"], "failed").catch(() => false);
//     await logEvent(key, "failed", { code: res instanceof Error ? res.name : `elevenlabs_${res.status}` }).catch(() => undefined);
//     return { ok: false, status: 502, code: "provider_error", message: "ElevenLabs could not place the call." };
//   }
//   const out = (await res.json().catch(() => ({}))) as { success?: boolean; conversation_id?: string; callSid?: string };
//   if (out.success === false) {
//     await transition(key, ["queued"], "failed").catch(() => false);
//     await logEvent(key, "failed", { code: "elevenlabs_refused" }).catch(() => undefined);
//     return { ok: false, status: 502, code: "provider_error", message: "ElevenLabs could not place the call." };
//   }
//   if (out.callSid) await setCallSid(key, out.callSid.slice(0, 64));
//   // The post-call webhook only accepts calls that reached ElevenLabs.
//   await logEvent(key, "conversation_connected", { channel: "elevenlabs", language: lang, conversationId: out.conversation_id?.slice(0, 128) ?? null });
//   return { ok: true, key };
// }
//
// export type PinResult = { verified: true } | { verified: false; attemptsLeft: number };
//
// /**
//  * Checks a spoken PIN for one ElevenLabs call. It must be the active access code of this call's own current approved
//  * revision. At most PIN_MAX_ATTEMPTS tries per call; the PIN itself is never stored or logged (only its keyed hash is compared).
//  */
// export async function verifyCallPin(call: { key: string; prescriptionId: string; stage: string }, startedRevisionId: string | null, rawPin: string): Promise<PinResult> {
//   if (call.stage === "confirmed") return { verified: true };
//   const n = await pinFailures(call.key);
//   if (n >= PIN_MAX_ATTEMPTS || !["queued", "answered"].includes(call.stage)) return { verified: false, attemptsLeft: 0 };
//   const ok = await pinMatchesCall(call.prescriptionId, startedRevisionId, rawPin.replace(/\D/g, ""));
//   if (ok && (await transition(call.key, ["queued", "answered"], "confirmed"))) {
//     await logEvent(call.key, "pin_verified", { revisionId: startedRevisionId });
//     return { verified: true };
//   }
//   await logEvent(call.key, "pin_failed", {});
//   return { verified: false, attemptsLeft: Math.max(0, PIN_MAX_ATTEMPTS - n - 1) };
// }
