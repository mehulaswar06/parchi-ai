import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { decideBolnaHelp, helpMessage, shapeAssistanceQueue, type AssistanceQueue } from "../assistance";
import type { BolnaCallEnd } from "../calls/bolnaPayload";
import { getDb } from "./client";
import { assistanceRequests, callEvents, calls, patients, prescriptions } from "./schema";

const CAP = 100;

/**
 * Called once per finished Bolna call (after the bolna_call_end event was written). Opens at most ONE request per call
 * (deterministic id, so a webhook redelivery inserts nothing) when the patient asked for help or said an emergency phrase.
 * Returns true when a request was created.
 */
export async function raiseBolnaAssistance(callKey: string, p: Pick<BolnaCallEnd, "answers" | "transcript">): Promise<boolean> {
  const d = decideBolnaHelp(p);
  if (!d.raise) return false;
  const db = getDb();
  const [c] = await db.select({ prescriptionId: calls.prescriptionId, patientId: prescriptions.patientId }).from(calls).innerJoin(prescriptions, eq(prescriptions.id, calls.prescriptionId)).where(eq(calls.key, callKey)).limit(1);
  if (!c) return false;
  const rows = await db.insert(assistanceRequests).values({
    id: `${callKey}:bolna_help`, prescriptionId: c.prescriptionId, patientId: c.patientId, callKey, channel: "call", message: helpMessage(d),
    urgent: d.urgent, urgentTerms: d.terms.length ? d.terms.map((t) => t.label).join("|") : null,
  }).onConflictDoNothing().returning({ id: assistanceRequests.id });
  return rows.length > 0;
}

/** Doctor-only view: open requests (urgent first, longest-waiting first) with the raising call's transcript. No phone numbers; the recording URL is reduced to a flag. */
export async function listOpenAssistance(now = new Date()): Promise<AssistanceQueue> {
  const db = getDb();
  const rows = await db.select({
    id: assistanceRequests.id, channel: assistanceRequests.channel, message: assistanceRequests.message, status: assistanceRequests.status, createdAt: assistanceRequests.createdAt,
    resolvedAt: assistanceRequests.resolvedAt, urgent: assistanceRequests.urgent, urgentTerms: assistanceRequests.urgentTerms, callKey: assistanceRequests.callKey,
    prescriptionId: assistanceRequests.prescriptionId, patientId: assistanceRequests.patientId, patientName: patients.name,
  }).from(assistanceRequests).leftJoin(patients, eq(patients.id, assistanceRequests.patientId)).where(eq(assistanceRequests.status, "open")).orderBy(desc(assistanceRequests.urgent), assistanceRequests.createdAt).limit(CAP);
  const keys = [...new Set(rows.map((r) => r.callKey).filter((k): k is string => !!k))];
  const ends = keys.length ? await db.select({ callKey: callEvents.callKey, payload: callEvents.payload }).from(callEvents).where(and(inArray(callEvents.callKey, keys), eq(callEvents.type, "bolna_call_end"))) : [];
  return shapeAssistanceQueue(rows, new Map(ends.map((e) => [e.callKey, e.payload])), now);
}

/** Resolves an OPEN request. Returns false when it does not exist or was already resolved (idempotent, nothing overwritten). */
export async function resolveAssistance(id: string, now = new Date()): Promise<boolean> {
  const rows = await getDb().update(assistanceRequests).set({ status: "resolved", resolvedAt: now }).where(and(eq(assistanceRequests.id, id), eq(assistanceRequests.status, "open"))).returning({ id: assistanceRequests.id });
  return rows.length > 0;
}

/** Server-side only: the stored recording URL (https only) of the call behind a request, or null. */
export async function getAssistanceRecordingUrl(id: string): Promise<string | null> {
  const db = getDb();
  const [r] = await db.select({ callKey: assistanceRequests.callKey }).from(assistanceRequests).where(eq(assistanceRequests.id, id)).limit(1);
  if (!r?.callKey) return null;
  const [e] = await db.select({ payload: callEvents.payload }).from(callEvents).where(and(eq(callEvents.callKey, r.callKey), eq(callEvents.type, "bolna_call_end"))).limit(1);
  const url = (e?.payload as { recordingUrl?: unknown } | null)?.recordingUrl;
  return typeof url === "string" && /^https:\/\//i.test(url) ? url : null;
}
