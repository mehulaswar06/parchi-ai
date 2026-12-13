import "server-only";
import { timingSafeEqual } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { accessCodeSecret, generateAccessCode, hashAccessCode } from "../confirm";
import { getDb } from "./client";
import { patientCodes } from "./schema";

/** App patient ids are short generated strings (e.g. "p_…"); anything else is refused before touching the database. */
export const isPatientId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id);

let ensured: Promise<unknown> | null = null;
/** Creates the table on first use (idempotent), so no separate migration step is needed. */
function ensureTable() {
  ensured ??= getDb().execute(sql`CREATE TABLE IF NOT EXISTS patient_codes (
    patient_id text PRIMARY KEY,
    code text NOT NULL UNIQUE,
    code_hash text UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
  )`).catch((e) => { ensured = null; throw e; });
  return ensured;
}

/** The patient's permanent call code, created on first request. Codes are unique across patients (DB constraint). */
export async function getOrCreatePatientCode(patientId: string): Promise<string> {
  if (!isPatientId(patientId)) throw new Error("invalid patient id");
  await ensureTable();
  const db = getDb();
  const secret = accessCodeSecret();
  const [existing] = await db.select({ code: patientCodes.code, codeHash: patientCodes.codeHash }).from(patientCodes).where(eq(patientCodes.patientId, patientId)).limit(1);
  if (existing) {
    if (!existing.codeHash && secret) await db.update(patientCodes).set({ codeHash: hashAccessCode(existing.code, secret) }).where(eq(patientCodes.patientId, patientId)).catch(() => undefined);
    return existing.code;
  }
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = generateAccessCode();
    const inserted = await db.insert(patientCodes).values({ patientId, code, codeHash: secret ? hashAccessCode(code, secret) : null })
      .onConflictDoNothing().returning({ code: patientCodes.code });
    if (inserted.length) return inserted[0].code;
    // Either another request created this patient's code meanwhile, or the random code is taken by another patient.
    const [now] = await db.select({ code: patientCodes.code }).from(patientCodes).where(eq(patientCodes.patientId, patientId)).limit(1);
    if (now) return now.code;
  }
  throw new Error("could not allocate a unique patient code");
}

/** Constant-time check of a typed code against the patient's code. False if the patient has no code yet. */
export async function patientCodeMatches(patientId: string, pin: string | null): Promise<boolean> {
  if (!isPatientId(patientId) || !pin || !/^\d{6}$/.test(pin)) return false;
  await ensureTable();
  const [row] = await getDb().select({ code: patientCodes.code }).from(patientCodes).where(eq(patientCodes.patientId, patientId)).limit(1);
  if (!row) return false;
  const a = Buffer.from(row.code), b = Buffer.from(pin);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Patient whose code hashes to `codeHash` (inbound PIN line), or null. */
export async function patientIdForCodeHash(codeHash: string): Promise<string | null> {
  await ensureTable();
  const [row] = await getDb().select({ patientId: patientCodes.patientId }).from(patientCodes).where(eq(patientCodes.codeHash, codeHash)).limit(1);
  return row?.patientId ?? null;
}
