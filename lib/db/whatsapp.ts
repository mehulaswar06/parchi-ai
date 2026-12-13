import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, isNotNull, like, lte, sql } from "drizzle-orm";
import { eventTypeForStatus, phoneTail, summarizeDelivery, type WaEventType } from "../whatsapp/format";
import { getDb } from "./client";
import { accessEvents, assistanceRequests, doseEvents, patients, prescriptions, revisions } from "./schema";

/**
 * WhatsApp persistence on the SHARED model, with no schema change: delivery events are rows in access_events
 * (call_sid = provider message id, type = wa_sent | wa_delivered | wa_read | wa_failed | wa_voice_sent, revision_id = the
 * revision that was sent). Patient replies go to assistance_requests (channel "whatsapp") and dose_events; STOP clears
 * patients.consent. No phone number or message text is ever stored here.
 */

/** Stored latest confirmed revision for a prescription + its patient. Null if not confirmed. */
export async function getSendContext(prescriptionId: string) {
  const db = getDb();
  const [rx] = await db.select({ status: prescriptions.status, current: prescriptions.currentRevisionId, patientId: prescriptions.patientId }).from(prescriptions).where(eq(prescriptions.id, prescriptionId)).limit(1);
  if (!rx) return { found: false as const };
  const [patient] = await db.select({ id: patients.id, phone: patients.phone, language: patients.language, consent: patients.consent }).from(patients).where(eq(patients.id, rx.patientId)).limit(1);
  const [rev] = rx.status === "confirmed" && rx.current ? await db.select().from(revisions).where(eq(revisions.id, rx.current)).limit(1) : [];
  return { found: true as const, patient: patient ?? null, revision: rev ?? null };
}

/** Idempotent per (message id, type): provider callbacks are retried. */
export async function recordWaEvent(e: { sid: string; type: WaEventType; revisionId: string; language?: string | null }) {
  const db = getDb();
  const [dup] = await db.select({ id: accessEvents.id }).from(accessEvents).where(and(eq(accessEvents.callSid, e.sid), eq(accessEvents.type, e.type))).limit(1);
  if (dup) return false;
  await db.insert(accessEvents).values({ id: randomUUID(), callSid: e.sid, type: e.type, revisionId: e.revisionId, language: e.language ?? null });
  return true;
}

/** Provider status callback: only for message ids we sent (wa_sent row exists). Returns whether it was recorded. */
export async function recordDeliveryStatus(sid: string, status: string) {
  const type = eventTypeForStatus(status);
  if (!type) return false;
  const [sent] = await getDb().select({ revisionId: accessEvents.revisionId, language: accessEvents.language }).from(accessEvents).where(and(eq(accessEvents.callSid, sid), eq(accessEvents.type, "wa_sent"))).limit(1);
  if (!sent?.revisionId) return false;
  return recordWaEvent({ sid, type, revisionId: sent.revisionId, language: sent.language });
}

export async function deliveryFor(prescriptionId: string) {
  const db = getDb();
  const revs = await db.select({ id: revisions.id }).from(revisions).where(eq(revisions.prescriptionId, prescriptionId));
  if (!revs.length) return null;
  const rows = await db.select({ sid: accessEvents.callSid, type: accessEvents.type }).from(accessEvents)
    .where(and(inArray(accessEvents.revisionId, revs.map((r) => r.id)), like(accessEvents.type, "wa\\_%"))).orderBy(desc(accessEvents.createdAt)).limit(60);
  return summarizeDelivery(rows);
}

export async function hasVoiceSent(revisionId: string) {
  const [r] = await getDb().select({ id: accessEvents.id }).from(accessEvents).where(and(eq(accessEvents.revisionId, revisionId), eq(accessEvents.type, "wa_voice_sent"))).limit(1);
  return !!r;
}

/** Patients whose stored phone matches a WhatsApp sender (last 10 digits). */
export async function patientsByPhone(digits: string) {
  const tail = phoneTail(digits);
  if (tail.length < 10) return [];
  return getDb().select({ id: patients.id, consent: patients.consent }).from(patients)
    .where(sql`right(regexp_replace(${patients.phone}, '\\D', '', 'g'), 10) = ${tail}`);
}

/** The patient's most recent confirmed prescription (the one a reply most plausibly refers to). */
async function latestConfirmedRx(patientId: string) {
  const [rx] = await getDb().select({ id: prescriptions.id }).from(prescriptions)
    .where(and(eq(prescriptions.patientId, patientId), eq(prescriptions.status, "confirmed"), isNotNull(prescriptions.currentRevisionId))).orderBy(desc(prescriptions.updatedAt)).limit(1);
  return rx ?? null;
}

/** "I need help" -> one open WhatsApp assistance request per patient (not duplicated while still open). */
export async function recordHelp(patientId: string) {
  const db = getDb();
  const [open] = await db.select({ id: assistanceRequests.id }).from(assistanceRequests).where(and(eq(assistanceRequests.patientId, patientId), eq(assistanceRequests.channel, "whatsapp"), eq(assistanceRequests.status, "open"))).limit(1);
  if (open) return false;
  const rx = await latestConfirmedRx(patientId);
  await db.insert(assistanceRequests).values({ id: randomUUID(), prescriptionId: rx?.id ?? null, patientId, channel: "whatsapp", message: "Patient replied 2 (help) on WhatsApp." });
  return true;
}

/** "Taken": marks the most recent pending dose that was due within the last 12 hours as taken. Returns how many rows changed. */
export async function recordDoseTaken(patientId: string, now = new Date()) {
  const rx = await latestConfirmedRx(patientId);
  if (!rx) return 0;
  const db = getDb();
  const [dose] = await db.select({ id: doseEvents.id }).from(doseEvents)
    .where(and(eq(doseEvents.prescriptionId, rx.id), eq(doseEvents.status, "pending"), lte(doseEvents.scheduledAt, now), gte(doseEvents.scheduledAt, new Date(now.getTime() - 12 * 3600_000))))
    .orderBy(desc(doseEvents.scheduledAt)).limit(1);
  if (!dose) return 0;
  await db.update(doseEvents).set({ status: "reported_taken", recordedAt: now }).where(and(eq(doseEvents.id, dose.id), eq(doseEvents.status, "pending")));
  return 1;
}

/** STOP: withdraws consent (calls and WhatsApp sends both refuse a patient without it). */
export async function recordOptOut(patientId: string) {
  await getDb().update(patients).set({ consent: false }).where(eq(patients.id, patientId));
}

/** Idempotency for patient-initiated requests: any access_events row for this session id means Meta is retrying a message we already took. */
export async function waSessionSeen(sessionId: string): Promise<boolean> {
  const [r] = await getDb().select({ id: accessEvents.id }).from(accessEvents).where(eq(accessEvents.callSid, sessionId)).limit(1);
  return !!r;
}
