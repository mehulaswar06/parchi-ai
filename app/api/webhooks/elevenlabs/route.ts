// DISABLED (2026-12-13, product decision): ElevenLabs conversational AI integration is commented out, not deleted.
// Nothing here runs or is routed. To restore, remove the leading "// " from each line below and the `export {};`.
// The Twilio PIN IVR, ElevenLabs prompt voices and approved-audio TTS do not depend on this file.
export {};

// import { createHmac, timingSafeEqual } from "node:crypto";
// import { and, eq } from "drizzle-orm";
// import { getCallContext } from "@/lib/db/calls";
// import { getDb } from "@/lib/db/client";
// import { callEvents } from "@/lib/db/schema";
// import { assistanceRequests } from "@/lib/db/schema";
//
// export const runtime = "nodejs";
// export const dynamic = "force-dynamic";
//
// /** Post-call transcription is inspected only for configured structured data; transcript/audio are never persisted or logged. */
// export async function POST(req: Request) {
//   const secret = process.env.ELEVENLABS_WEBHOOK_SECRET;
//   if (!secret) return new Response(null, { status: 503 });
//   if (Number(req.headers.get("content-length") || 0) > 1_000_000) return new Response(null, { status: 413 });
//   const raw = await req.text();
//   if (raw.length > 1_000_000) return new Response(null, { status: 413 });
//   const sig = req.headers.get("elevenlabs-signature") ?? "";
//   const match = /^t=(\d+),v0=([a-f0-9]{64})$/i.exec(sig);
//   if (!match || Math.abs(Date.now() / 1000 - Number(match[1])) > 300) return new Response(null, { status: 401 });
//   const expected = createHmac("sha256", secret).update(`${match[1]}.${raw}`).digest("hex");
//   if (!timingSafeEqual(Buffer.from(expected), Buffer.from(match[2].toLowerCase()))) return new Response(null, { status: 401 });
//   let event: unknown;
//   try { event = JSON.parse(raw); } catch { return new Response(null, { status: 400 }); }
//   const e = event as { type?: string; data?: {
//     conversation_id?: string; status?: string; metadata?: { call_duration_secs?: number; start_time_unix_secs?: number };
//     analysis?: { data_collection_results?: Record<string, { value?: unknown }> };
//     conversation_initiation_client_data?: { dynamic_variables?: { parchi_call_ref?: string } };
//   } };
//   if (e.type !== "post_call_transcription") return new Response(null, { status: 204 });
//   const data = e.data;
//   const key = data?.conversation_initiation_client_data?.dynamic_variables?.parchi_call_ref;
//   if (!key || !data?.conversation_id || key.length > 64 || data.conversation_id.length > 128) return new Response(null, { status: 400 });
//   const call = await getCallContext(key);
//   if (!call) return new Response(null, { status: 404 });
//   const [connected] = await getDb().select({ id: callEvents.id }).from(callEvents).where(and(eq(callEvents.callKey, key), eq(callEvents.type, "conversation_connected"))).limit(1);
//   if (!connected) return new Response(null, { status: 409 });
//
//   const values = data.analysis?.data_collection_results ?? {};
//   const val = (name: string) => values[name]?.value;
//   const bool = (name: string) => val(name) === true;
//   const safe = (name: string, max = 300) => typeof val(name) === "string" ? (val(name) as string).replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, max) : null;
//   const duration = Number.isFinite(data.metadata?.call_duration_secs) ? Math.max(0, Math.min(86400, Math.floor(data.metadata!.call_duration_secs!))) : null;
//   const payload = {
//     conversationId: data.conversation_id,
//     status: (data.status ?? "").slice(0, 32),
//     duration,
//     languageUsed: safe("language_used", 16),
//     prescriptionRequested: bool("prescription_requested"),
//     prescriptionExplained: bool("prescription_explained"),
//     helpRequested: bool("help_requested"),
//     callbackRequested: bool("callback_requested"),
//     patientConcern: safe("patient_concern"),
//     concernSummary: safe("concern_summary"),
//     explicitMedicationResponse: safe("explicit_medication_response", 32),
//   };
//   await getDb().insert(callEvents).values({ id: `conv:${data.conversation_id}`, callKey: key, type: "conversation_outcome", payload }).onConflictDoNothing();
//   for (const [requested, kind] of [[payload.helpRequested, "assistance_requested"], [payload.callbackRequested, "callback_requested"]] as const) {
//     if (!requested) continue;
//     await getDb().insert(assistanceRequests).values({ id: `${key}:${kind}`, prescriptionId: call.prescriptionId, patientId: call.patientId, channel: "call", message: payload.concernSummary || (kind === "callback_requested" ? "Patient requested a doctor callback." : "Patient requested clinic assistance.") }).onConflictDoNothing();
//   }
//   return new Response(null, { status: 204 });
// }
