// DISABLED (2026-12-13, product decision): ElevenLabs conversational AI integration is commented out, not deleted.
// Nothing here runs or is routed. To restore, remove the leading "// " from each line below and the `export {};`.
// The Twilio PIN IVR, ElevenLabs prompt voices and approved-audio TTS do not depend on this file.
export {};

// import { z } from "zod";
// import type { RevisionSnapshot } from "@/lib/confirm";
// import { verifyCallPin } from "@/lib/calls/agentCall";
// import { verifyConversationTool } from "@/lib/calls/conversation";
// import { getCallContext, getCallStartedRevision, getStartContext, logEvent } from "@/lib/db/calls";
// import { getDb } from "@/lib/db/client";
// import { getApprovedDoseText, getDoseContext, recordDoseResponse } from "@/lib/db/reminders";
// import { getRevision } from "@/lib/db/revisions";
// import { assistanceRequests, callEvents, doseEvents } from "@/lib/db/schema";
// import { and, eq, inArray } from "drizzle-orm";
//
// export const runtime = "nodejs";
// export const dynamic = "force-dynamic";
//
// /** ElevenLabs server-side webhook tool. Configure a single tool with the signed call token as Bearer auth. */
// const Body = z.object({
//   callRef: z.string().min(8).max(64),
//   action: z.enum(["verify_pin", "instructions", "repeat", "doses", "dose", "medication_response", "assistance", "callback"]),
//   pin: z.string().max(40).optional(), // spoken 6-digit prescription PIN (verify_pin only); never stored or logged
//   medicineId: z.string().max(64).optional(),
//   doseEventId: z.string().max(150).optional(),
//   response: z.enum(["taken", "not_taken"]).optional(),
//   concern: z.string().max(300).optional(),
// }).strict();
// const fail = (status: number) => Response.json({ error: status === 401 ? "Unauthorized" : "Unavailable" }, { status });
//
// export async function POST(req: Request) {
//   const body = Body.safeParse(await req.json().catch(() => null));
//   if (!body.success) return fail(400);
//   const b = body.data;
//   if (!verifyConversationTool((req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""), b.callRef)) return fail(401);
//   const call = await getCallContext(b.callRef);
//   if (!call) return fail(403);
//   if (b.action === "verify_pin") {
//     // ElevenLabs end-to-end calls: nothing is disclosed until the spoken PIN matches this call's current approved revision.
//     const current = await getStartContext(call.prescriptionId);
//     if (!current || !current.consent || current.status !== "confirmed" || current.patientId !== call.patientId) return fail(409);
//     const started = await getCallStartedRevision(call.key);
//     if (!started || started !== current.currentRevisionId) return fail(409);
//     return Response.json(await verifyCallPin(call, started, b.pin ?? ""));
//   }
//   if (call.stage !== "confirmed") return fail(403);
//   const current = await getStartContext(call.prescriptionId);
//   if (!current || !current.consent || current.status !== "confirmed" || current.patientId !== call.patientId || !current.currentRevisionId) return fail(409);
//   if ((await getCallStartedRevision(call.key)) !== current.currentRevisionId) return fail(409);
//
//   if (b.action === "instructions" || b.action === "repeat") {
//     const rev = await getRevision(current.currentRevisionId);
//     if (!rev || rev.prescriptionId !== call.prescriptionId) return fail(409);
//     const snap = rev.snapshot as RevisionSnapshot;
//     const lang = current.language === "mr" ? "mr" : "hi";
//     const lines = snap.scripts[lang].lines;
//     const medicine = b.medicineId ? snap.draft.medicines.find((m) => m.id === b.medicineId) : null;
//     if (b.medicineId && !medicine) return fail(404);
//     const selected = medicine ? [lines.filter((l) => l.kind === "medicine")[snap.draft.medicines.indexOf(medicine)]] : lines;
//     if (b.action === "repeat") await logEvent(call.key, "prescription_replay_requested", { revisionId: rev.id });
//     return Response.json({ revisionId: rev.id, language: lang, instructions: selected.map((l) => l.text) });
//   }
//   if (b.action === "doses") {
//     const rows = await getDb().select({ id: doseEvents.id, scheduledAt: doseEvents.scheduledAt, medicineId: doseEvents.medicineId, status: doseEvents.status }).from(doseEvents)
//       .where(and(eq(doseEvents.prescriptionId, call.prescriptionId), inArray(doseEvents.status, ["pending", "no_response"]))).limit(50);
//     return Response.json({ doses: rows.filter((d) => d.id.startsWith(`${current.currentRevisionId}:`)).slice(0, 10).map((d) => ({ doseEventId: d.id, scheduledAt: d.scheduledAt?.toISOString() ?? null, medicineId: d.medicineId, status: d.status })) });
//   }
//   if (b.action === "dose" || b.action === "medication_response") {
//     if (!b.doseEventId) return fail(400);
//     const dose = await getDoseContext(b.doseEventId);
//     if (!dose || dose.patientId !== call.patientId || dose.prescriptionId !== call.prescriptionId || dose.currentRevisionId !== current.currentRevisionId || !b.doseEventId.startsWith(`${current.currentRevisionId}:`)) return fail(403);
//     if (b.action === "dose") {
//       const text = await getApprovedDoseText(b.doseEventId);
//       return text ? Response.json({ doseEventId: b.doseEventId, ...text }) : fail(409);
//     }
//     if (!b.response) return fail(400);
//     if (!dose.scheduledAt || dose.scheduledAt.getTime() > Date.now() + 5 * 60_000) return fail(409);
//     const written = await recordDoseResponse(call.key, b.doseEventId, b.response, { patientId: call.patientId, prescriptionId: call.prescriptionId });
//     return Response.json({ recorded: written });
//   }
//   const concern = (b.concern ?? "").replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, 300);
//   const type = b.action === "callback" ? "callback_requested" : "assistance_requested";
//   const db = getDb();
//   await db.insert(callEvents).values({ id: `${call.key}:${type}`, callKey: call.key, type, payload: { revisionId: current.currentRevisionId } }).onConflictDoNothing();
//   await db.insert(assistanceRequests).values({ id: `${call.key}:${type}`, prescriptionId: call.prescriptionId, patientId: call.patientId, channel: "call", message: concern || (b.action === "callback" ? "Patient requested a doctor callback." : "Patient requested clinic assistance.") }).onConflictDoNothing();
//   return Response.json({ recorded: true, urgentGuidance: "For urgent symptoms, seek immediate local medical assistance; do not wait for a callback." });
// }
