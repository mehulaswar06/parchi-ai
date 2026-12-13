import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { RevisionSnapshot } from "../confirm";
import { DOSE_STATUS_FOR, EVENT_FOR, OPEN_DOSE_STATUSES, revisionIdOfDose, type ApprovedDoseText, type ReminderOutcome } from "../calls/reminder";
import { getDb } from "./client";
import { assistanceRequests, callEvents, doseEvents, patients, prescriptions, revisions } from "./schema";

/** Everything /api/calls/remind needs to validate one dose event. */
export async function getDoseContext(doseEventId: string) {
  const [row] = await getDb().select({
    doseStatus: doseEvents.status, scheduledAt: doseEvents.scheduledAt, prescriptionId: doseEvents.prescriptionId, medicineId: doseEvents.medicineId,
    rxStatus: prescriptions.status, currentRevisionId: prescriptions.currentRevisionId,
    patientId: patients.id, phone: patients.phone, consent: patients.consent, language: patients.language,
  }).from(doseEvents).innerJoin(prescriptions, eq(prescriptions.id, doseEvents.prescriptionId)).innerJoin(patients, eq(patients.id, prescriptions.patientId)).where(eq(doseEvents.id, doseEventId)).limit(1);
  return row ?? null;
}

/** The dose event a reminder call is bound to (recorded in its "started" event; never a client value at webhook time). */
export async function getReminderDoseId(callKey: string): Promise<string | null> {
  const ev = await getDb().select({ payload: callEvents.payload }).from(callEvents).where(and(eq(callEvents.callKey, callKey), eq(callEvents.type, "started")));
  for (const e of ev) { const p = e.payload as { kind?: string; doseEventId?: string } | null; if (p?.kind === "reminder" && p.doseEventId) return p.doseEventId; }
  return null;
}

/** Approved name/dose of the dose's medicine from its stored revision, only if the dose is still open AND on the latest confirmed revision. Else null. */
export async function getApprovedDoseText(doseEventId: string): Promise<ApprovedDoseText | null> {
  const ctx = await getDoseContext(doseEventId);
  if (!ctx || ctx.rxStatus !== "confirmed" || !(OPEN_DOSE_STATUSES as readonly string[]).includes(ctx.doseStatus)) return null;
  const revId = revisionIdOfDose(doseEventId);
  if (!revId || revId !== ctx.currentRevisionId) return null;
  const [rev] = await getDb().select({ snapshot: revisions.snapshot }).from(revisions).where(eq(revisions.id, revId)).limit(1);
  const med = (rev?.snapshot as RevisionSnapshot | undefined)?.draft?.medicines?.find((m) => m.id === ctx.medicineId);
  if (!med?.name) return null;
  return { name: med.name, dose: med.dose ?? null };
}

/**
 * Records the patient's key press against THIS dose event only. The update is conditional on the dose still being open, so a
 * superseded (or already answered) dose is never overwritten. Returns false (and writes nothing) in that case.
 */
export async function recordDoseResponse(callKey: string, doseEventId: string, outcome: ReminderOutcome, p: { patientId: string; prescriptionId: string }): Promise<boolean> {
  const db = getDb();
  const now = new Date();
  const updated = await db.update(doseEvents).set({ status: DOSE_STATUS_FOR[outcome], recordedAt: now })
    .where(and(eq(doseEvents.id, doseEventId), inArray(doseEvents.status, [...OPEN_DOSE_STATUSES]))).returning({ id: doseEvents.id });
  if (updated.length === 0) return false;
  await db.insert(callEvents).values({ id: randomUUID(), callKey, type: EVENT_FOR[outcome], payload: { doseEventId } });
  if (outcome === "help") await db.insert(assistanceRequests).values({ id: randomUUID(), prescriptionId: p.prescriptionId, patientId: p.patientId, channel: "call", message: `Patient asked for help during a dose reminder call (dose event ${doseEventId}).` });
  return true;
}

/** Unanswered / not confirmed: a still-pending dose becomes no_response (never taken). No-op for reported or superseded doses. */
export async function markDoseNoResponse(doseEventId: string) {
  await getDb().update(doseEvents).set({ status: "no_response", recordedAt: new Date() }).where(and(eq(doseEvents.id, doseEventId), eq(doseEvents.status, "pending")));
}

/** Called when a call ends without a confirm: if it was a reminder call, flag its dose no_response. */
export async function markReminderCallNoResponse(callKey: string) {
  const id = await getReminderDoseId(callKey);
  if (id) await markDoseNoResponse(id);
}
