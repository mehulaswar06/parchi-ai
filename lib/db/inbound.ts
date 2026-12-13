import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb } from "./client";
import { patientIdForCodeHash } from "./patientCodes";
import { accessCodes, accessEvents, assistanceRequests, callEvents, calls, patients, prescriptions, revisions } from "./schema";
import { LOCK_WINDOW_MS } from "../inbound/flow";
import { DEMO_DOCTOR } from "../types";

const FAIL_TYPES = ["code_not_found", "code_expired", "code_revoked"];

export async function recordAccessEvent(e: { callSid: string; type: string; codeHash?: string | null; callerHash?: string | null; revisionId?: string | null; language?: string | null }) {
  const id = e.type === "call_started" || e.type === "code_ok" ? `${e.callSid}:${e.type}` : randomUUID();
  await getDb().insert(accessEvents).values({ id, callSid: e.callSid, type: e.type, codeHash: e.codeHash ?? null, callerHash: e.callerHash ?? null, revisionId: e.revisionId ?? null, language: e.language ?? null }).onConflictDoNothing();
}

/** A verified PIN links an inbound Twilio call to exactly one patient and approved revision. */
export async function linkInboundCall(callSid: string, prescriptionId: string, revisionId: string, language: string) {
  const key = `inbound:${callSid}`;
  const db = getDb();
  await db.insert(calls).values({ key, prescriptionId, to: "", firstName: "", callSid, stage: "answered" }).onConflictDoNothing();
  await db.insert(callEvents).values({ id: `${key}:started`, callKey: key, type: "started", payload: { kind: "inbound", direction: "incoming", doctorId: DEMO_DOCTOR.id, revisionId, language } }).onConflictDoNothing();
}

/** Failures in the last hour for this code hash and for this caller hash (DB-backed, so it works across Cloud Run instances). */
export async function recentFailures(codeHash: string | null, callerHash: string | null, now = Date.now()) {
  const since = new Date(now - LOCK_WINDOW_MS);
  const count = async (col: typeof accessEvents.codeHash | typeof accessEvents.callerHash, v: string | null) => {
    if (!v) return 0;
    const [r] = await getDb().select({ n: sql<number>`count(*)::int` }).from(accessEvents).where(and(eq(col, v), inArray(accessEvents.type, FAIL_TYPES), gte(accessEvents.createdAt, since)));
    return r?.n ?? 0;
  };
  return { code: await count(accessEvents.codeHash, codeHash), caller: await count(accessEvents.callerHash, callerHash) };
}

/** The code row (by HMAC hash) plus its revision's prescription; `current` is true only when that revision is still the confirmed, live one. */
export async function lookupCode(codeHash: string) {
  const [row] = await getDb().select({ code: accessCodes.code, expiresAt: accessCodes.expiresAt, revokedAt: accessCodes.revokedAt, revisionId: accessCodes.revisionId })
    .from(accessCodes).where(eq(accessCodes.code, codeHash)).limit(1);
  if (!row) return lookupPatientCode(codeHash);
  const [rev] = await getDb().select({ prescriptionId: revisions.prescriptionId }).from(revisions).where(eq(revisions.id, row.revisionId)).limit(1);
  const [rx] = rev ? await getDb().select({ status: prescriptions.status, current: prescriptions.currentRevisionId, patientId: prescriptions.patientId }).from(prescriptions).where(eq(prescriptions.id, rev.prescriptionId)).limit(1) : [];
  return { ...row, prescriptionId: rev?.prescriptionId ?? null, patientId: rx?.patientId ?? null, current: !!rx && rx.status === "confirmed" && rx.current === row.revisionId };
}

/**
 * A patient's permanent call code (patient_codes.code_hash) resolves to that patient's most recently updated
 * confirmed prescription and its current approved revision. It never expires; editing the prescription moves it
 * to the new revision once reconfirmed.
 */
async function lookupPatientCode(codeHash: string) {
  const patientId = await patientIdForCodeHash(codeHash).catch(() => null);
  if (!patientId) return null;
  const [rx] = await getDb().select({ id: prescriptions.id, current: prescriptions.currentRevisionId }).from(prescriptions)
    .where(and(eq(prescriptions.patientId, patientId), eq(prescriptions.status, "confirmed"))).orderBy(desc(prescriptions.updatedAt)).limit(1);
  if (!rx?.current) return null;
  return { code: codeHash, expiresAt: null as Date | null, revokedAt: null as Date | null, revisionId: rx.current, prescriptionId: rx.id as string | null, patientId: patientId as string | null, current: true };
}

export async function createCallAssistance(p: { prescriptionId: string | null; patientId: string | null }) {
  await getDb().insert(assistanceRequests).values({ id: randomUUID(), prescriptionId: p.prescriptionId, patientId: p.patientId, channel: "call", message: "Patient pressed 2 (help) on the Parchi Suno phone line." });
}

/** The patient's default language ("hi" | "mr") for the call; Hindi if the record is missing or odd. */
export async function patientLanguage(patientId: string | null): Promise<"hi" | "mr"> {
  if (!patientId) return "hi";
  const [r] = await getDb().select({ language: patients.language }).from(patients).where(eq(patients.id, patientId)).limit(1);
  return r?.language === "mr" ? "mr" : "hi";
}
