import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { COMPLETED_UNCONFIRMED, eventTypeFor, isTerminalStatus, playbackEventId, pollDecision, pollTimeoutEventId, shouldLogPlayback, stageEffect, statusEventId, POLL_MIN_INTERVAL_MS } from "../calls/status";
import { fetchBolnaStatus } from "../calls/bolna";
import { bolnaEndEventId, bolnaStageEffect, type BolnaCallEnd } from "../calls/bolnaPayload";
import { getCallConfig } from "../calls/config";
import { fetchCallStatus } from "../calls/twilio";
import { getDb } from "./client";
import { markReminderCallNoResponse } from "./reminders";
import { raiseBolnaAssistance } from "./assistance";
import { assistanceRequests, callEvents, calls, patients, prescriptions } from "./schema";

/**
 * Outbound call state in Postgres (replaces the in-memory store; Cloud Run instances are stateless).
 * calls.stage: queued | answered | confirmed | done | no_response | failed. Event payloads never hold phone numbers or key presses.
 * Revision and language are not columns: the "started" event records them; the live flow always re-resolves the latest confirmed revision.
 */
export async function getStartContext(prescriptionId: string) {
  const [row] = await getDb().select({
    status: prescriptions.status, currentRevisionId: prescriptions.currentRevisionId,
    patientId: patients.id, phone: patients.phone, consent: patients.consent, language: patients.language,
  }).from(prescriptions).innerJoin(patients, eq(patients.id, prescriptions.patientId)).where(eq(prescriptions.id, prescriptionId)).limit(1);
  return row ?? null;
}

export async function createCall(c: { key: string; prescriptionId: string; to: string; started: Record<string, unknown> }) {
  const db = getDb();
  await db.batch([
    db.insert(calls).values({ key: c.key, prescriptionId: c.prescriptionId, to: c.to, firstName: "" }),
    db.insert(callEvents).values({ id: randomUUID(), callKey: c.key, type: "started", payload: c.started }),
  ]);
}

/** The call plus its patient's id and preferred language. */
export async function getCallContext(key: string) {
  const [row] = await getDb().select({
    key: calls.key, prescriptionId: calls.prescriptionId, stage: calls.stage, attempts: calls.attempts,
    patientId: patients.id, language: patients.language,
  }).from(calls).innerJoin(prescriptions, eq(prescriptions.id, calls.prescriptionId)).innerJoin(patients, eq(patients.id, prescriptions.patientId)).where(eq(calls.key, key)).limit(1);
  return row ?? null;
}

/** Atomic compare-and-set on the stage. Returns false when the call was not in one of `from`. */
export async function transition(key: string, from: string[], to: string, extra: { attempts?: number } = {}): Promise<boolean> {
  const rows = await getDb().update(calls).set({ stage: to, updatedAt: new Date(), ...extra }).where(and(eq(calls.key, key), inArray(calls.stage, from))).returning({ key: calls.key });
  return rows.length > 0;
}
export async function setCallSid(key: string, callSid: string) {
  await getDb().update(calls).set({ callSid, updatedAt: new Date() }).where(eq(calls.key, key));
}
export async function bumpAttempts(key: string, attempts: number) {
  await getDb().update(calls).set({ attempts, updatedAt: new Date() }).where(eq(calls.key, key));
}
export async function logEvent(key: string, type: string, payload?: Record<string, unknown>) {
  await getDb().insert(callEvents).values({ id: randomUUID(), callKey: key, type, payload: payload ?? null });
}
export async function createAssistance(c: { prescriptionId: string; patientId: string }) {
  await getDb().insert(assistanceRequests).values({ id: randomUUID(), prescriptionId: c.prescriptionId, patientId: c.patientId, channel: "call", message: "Patient asked for assistance during an outbound call." });
}
export async function getCallStatus(key: string) {
  const db = getDb();
  const [row] = await db.select({ stage: calls.stage, prescriptionId: calls.prescriptionId }).from(calls).where(eq(calls.key, key)).limit(1);
  if (!row) return null;
  const ev = await db.select({ type: callEvents.type }).from(callEvents).where(eq(callEvents.callKey, key));
  return { ...row, assistance: ev.some((e) => e.type === "assistance"), playbackCompleted: ev.some((e) => e.type === "prescription_playback_completed") };
}

/** Idempotent event insert: the same deterministic id twice is a no-op. Returns true when a row was written. */
async function logEventOnce(key: string, id: string, type: string, payload?: Record<string, unknown>) {
  const rows = await getDb().insert(callEvents).values({ id, callKey: key, type, payload: payload ?? null }).onConflictDoNothing().returning({ id: callEvents.id });
  return rows.length > 0;
}

/** Records a Twilio call status exactly once (one call_events row per status) and moves calls.stage. Safe to call repeatedly / concurrently. */
export async function recordTwilioStatus(key: string, status: string, extra: { answeredBy?: string | null; provider?: "twilio" | "bolna" } = {}) {
  await getDb().update(calls).set({ twilioStatus: status, updatedAt: new Date() }).where(eq(calls.key, key));
  const type = eventTypeFor(status);
  if (type) await logEventOnce(key, statusEventId(key, status), type, extra.answeredBy ? { answeredBy: extra.answeredBy } : undefined);
  const bolna = extra.provider === "bolna";
  const eff = bolna ? bolnaStageEffect(status, extra.answeredBy === "machine") : stageEffect(status);
  const moved = eff ? await transition(key, eff.from, eff.to) : false;
  if (moved && eff?.to === "no_response") await markReminderCallNoResponse(key).catch(() => undefined);
  if (eff && !moved && !bolna && status === "completed") {
    // Completed without ever confirming: unanswered / not confirmed. Never "done" and never heard.
    if (await transition(key, [...COMPLETED_UNCONFIRMED.from], COMPLETED_UNCONFIRMED.to)) { await logEventOnce(key, `${key}:no_response`, "no_response", { reason: "completed_unconfirmed" }); await markReminderCallNoResponse(key).catch(() => undefined); }
  }
}

/** Menu webhook arrived => the approved <Play> finished. Logs prescription_playback_completed once, and only if audio was really served. */
export async function recordPlaybackCompleted(key: string) {
  const ev = await getDb().select({ type: callEvents.type, payload: callEvents.payload }).from(callEvents).where(eq(callEvents.callKey, key));
  if (shouldLogPlayback(ev)) await logEventOnce(key, playbackEventId(key), "prescription_playback_completed");
}

/**
 * Called from every GET /api/calls/result. At most one Twilio fetch per call per POLL_MIN_INTERVAL_MS (atomic claim on
 * calls.last_polled_at, so concurrent tabs/instances cannot hammer Twilio), none after a terminal status, and a poll_timeout
 * event once the call is older than the poll window. Failures are swallowed: the dashboard simply polls again.
 */
export async function pollTwilioStatus(key: string) {
  const db = getDb();
  const [c] = await db.select({ callSid: calls.callSid, status: calls.twilioStatus, lastPolledAt: calls.lastPolledAt, createdAt: calls.createdAt }).from(calls).where(eq(calls.key, key)).limit(1);
  if (!c) return;
  const timedOut = (await db.select({ id: callEvents.id }).from(callEvents).where(eq(callEvents.id, pollTimeoutEventId(key))).limit(1)).length > 0;
  const now = new Date();
  const d = pollDecision({ callSid: c.callSid, lastStatus: c.status, lastPolledAt: c.lastPolledAt, createdAt: c.createdAt, timedOut, now });
  if (d === "timeout") { await logEventOnce(key, pollTimeoutEventId(key), "poll_timeout"); return; }
  if (d !== "poll") return;
  const claimed = await db.update(calls).set({ lastPolledAt: now }).where(and(
    eq(calls.key, key), or(isNull(calls.lastPolledAt), lt(calls.lastPolledAt, new Date(now.getTime() - POLL_MIN_INTERVAL_MS))),
  )).returning({ key: calls.key });
  if (claimed.length === 0) return;
  try {
    const r = getCallConfig().provider === "bolna" ? await fetchBolnaStatus(c.callSid) : await fetchCallStatus(c.callSid);
    if (r.status !== c.status) await recordTwilioStatus(key, r.status, { answeredBy: r.answeredBy, provider: getCallConfig().provider });
  } catch (e) { console.warn(`[calls] status poll error: ${(e as Error).name}`); }
}

/**
 * Bolna webhook delivery, keyed by execution_id (= calls.call_sid). Idempotent: status events and the single
 * `bolna_call_end` event (transcript, extracted answers, recording ref) use deterministic ids, so a redelivery changes nothing.
 * Late non-terminal deliveries after a terminal status are ignored.
 */
export async function recordBolnaWebhook(p: BolnaCallEnd): Promise<"unknown_call" | "recorded" | "duplicate" | "ignored"> {
  const db = getDb();
  const [c] = await db.select({ key: calls.key, status: calls.twilioStatus }).from(calls).where(eq(calls.callSid, p.executionId)).limit(1);
  if (!c) return "unknown_call";
  const terminal = isTerminalStatus(p.status);
  if (!terminal && isTerminalStatus(c.status)) return "ignored";
  if (!terminal && p.status === "queued") return "ignored"; // queued/scheduled/etc. carry nothing we record
  await recordTwilioStatus(c.key, p.status, { answeredBy: p.voicemail ? "machine" : null, provider: "bolna" });
  if (!terminal) return "recorded";
  const wrote = await logEventOnce(c.key, bolnaEndEventId(c.key), "bolna_call_end", {
    status: p.rawStatus, transcript: p.transcript, summary: p.summary, answers: p.answers, recordingUrl: p.recordingUrl,
    durationSec: p.durationSec, terminationReason: p.terminationReason, voicemail: p.voicemail,
  });
  if (wrote) await raiseBolnaAssistance(c.key, p).catch((e) => console.warn(`[bolna] assistance error: ${(e as Error).name}`));
  return wrote ? "recorded" : "duplicate";
}

/** What the Bolna script tool needs to bind a tool request to OUR call record (the dialled number never comes from the agent). */
export async function getBolnaToolCall(key: string) {
  const [row] = await getDb().select({
    key: calls.key, callSid: calls.callSid, to: calls.to, prescriptionId: calls.prescriptionId, stage: calls.stage, createdAt: calls.createdAt, language: patients.language,
  }).from(calls).innerJoin(prescriptions, eq(prescriptions.id, calls.prescriptionId)).innerJoin(patients, eq(patients.id, prescriptions.patientId)).where(eq(calls.key, key)).limit(1);
  return row ?? null;
}
