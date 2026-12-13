// DISABLED (2026-12-13, product decision): ElevenLabs conversational AI integration is commented out, not deleted.
// Nothing here runs or is routed. To restore, remove the leading "// " from each line below and the `export {};`.
// The Twilio PIN IVR, ElevenLabs prompt voices and approved-audio TTS do not depend on this file.
export {};

// import "server-only";
// import type { RevisionSnapshot } from "../confirm";
// import { getRevision } from "../db/revisions";
// import { getCallStartedRevision, getStartContext } from "../db/calls";
// import { createHmac, timingSafeEqual } from "node:crypto";
//
// const toolSecret = () => process.env.PARCHI_CONVERSATION_TOOL_SECRET || "";
// const AGENT_PROMPT = `You are Parchi, an AI telephone assistant for a doctor-approved synthetic prescription. The recipient passed Parchi's telephone authorization gate before this conversation. Start in {{preferred_language}} and switch among Hindi, Marathi and English when requested. The only medical instructions you may communicate are the exact doctor-approved instructions below or the current approved instructions returned by the Parchi tool. Do not diagnose, prescribe, suggest medicines, change a dose, infer missed details, or give other medical advice. If the patient asks for repetition, use the repeat tool and repeat only the approved text. If they request help or a doctor callback, use the appropriate tool and tell them the request was recorded only if it succeeds. Record a medication response only after the patient explicitly states whether a specific scheduled dose was taken, using the current dose reference from the tool. A connected or completed call is never evidence of taking a medicine. If the patient describes potentially urgent symptoms, tell them to seek immediate local medical assistance rather than wait for a callback. Do not promise a callback time. Allow interruptions and answer briefly. Never speak the call reference, tool token, or internal IDs.\n\nDoctor-approved instructions:\n{{approved_instructions}}`;
// export function signConversationTool(callKey: string, now = Date.now()) {
//   const exp = Math.floor(now / 1000) + 60 * 60;
//   const body = `${callKey}.${exp}`;
//   return `${body}.${createHmac("sha256", toolSecret()).update(body).digest("base64url")}`;
// }
// export function verifyConversationTool(token: string, callKey: string, now = Date.now()) {
//   if (toolSecret().length < 32 || token.length > 200) return false;
//   const [key, expires, signature, extra] = token.split(".");
//   if (extra !== undefined || key !== callKey || !/^\d+$/.test(expires || "") || Number(expires) * 1000 < now) return false;
//   const expected = createHmac("sha256", toolSecret()).update(`${key}.${expires}`).digest("base64url");
//   const a = Buffer.from(signature || ""), b = Buffer.from(expected);
//   return a.length === b.length && timingSafeEqual(a, b);
// }
//
// /** The registered-call route keeps Twilio's number routing and the existing IVR in Parchi. */
// export function conversationEnabled() {
//   return process.env.PARCHI_ENABLE_CONVERSATIONAL_CALLS === "true"
//     && !!process.env.ELEVENLABS_API_KEY
//     && !!process.env.ELEVENLABS_AGENT_ID
//     && !!process.env.ELEVENLABS_WEBHOOK_SECRET
//     && toolSecret().length >= 32;
// }
//
// export async function registerApprovedCall(input: { prescriptionId: string; revisionId: string; callKey: string; from: string; to: string; direction: "inbound" | "outbound" }): Promise<string | null> {
//   if (!conversationEnabled()) return null;
//   const { prescriptionId, revisionId, callKey, from, to, direction } = input;
//   const current = await getStartContext(prescriptionId);
//   if (!current || current.status !== "confirmed" || !current.consent || current.currentRevisionId !== revisionId) return null;
//   if ((await getCallStartedRevision(callKey)) !== revisionId) return null;
//   const rev = await getRevision(revisionId);
//   if (!rev || rev.prescriptionId !== prescriptionId) return null;
//   const snap = rev.snapshot as RevisionSnapshot;
//   const lang = current.language === "mr" ? "mr" : "hi";
//   const speech = snap.scripts?.[lang]?.speech;
//   if (!speech) return null;
//
//   if (!/^\+\d{8,15}$/.test(from) || !/^\+\d{8,15}$/.test(to)) return null;
//   const res = await fetch("https://api.elevenlabs.io/v1/convai/twilio/register-call", {
//     method: "POST",
//     headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "content-type": "application/json" },
//     body: JSON.stringify({
//       agent_id: process.env.ELEVENLABS_AGENT_ID,
//       from_number: from,
//       to_number: to,
//       direction,
//       conversation_initiation_client_data: { conversation_config_override: { agent: {
//         prompt: { prompt: AGENT_PROMPT },
//         first_message: lang === "mr" ? "नमस्कार, मी पार्चीचा ए आय सहाय्यक आहे. तुम्हाला औषधाच्या सूचना ऐकायच्या आहेत का?" : "नमस्ते, मैं पार्ची का ए आई सहायक हूँ। क्या आप अपनी दवा की निर्देश सुनना चाहेंगे?",
//         language: lang,
//       } }, dynamic_variables: {
//         parchi_call_ref: callKey,
//         secret__parchi_tool_token: signConversationTool(callKey),
//         approved_revision: revisionId,
//         approved_instructions: speech,
//         preferred_language: lang,
//       } },
//     }),
//     signal: AbortSignal.timeout(8000),
//   });
//   if (!res.ok) throw new Error(`ElevenLabs register-call HTTP ${res.status}`);
//   const responseText = await res.text();
//   const twiml = responseText.trim().startsWith('"') ? JSON.parse(responseText) as string : responseText;
//   if (!twiml.startsWith("<?xml") && !twiml.startsWith("<Response")) throw new Error("ElevenLabs returned invalid TwiML");
//   if (!twiml.includes("<Connect") || !twiml.includes("<Stream")) throw new Error("ElevenLabs returned no media stream");
//   return twiml;
// }
