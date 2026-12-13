import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { ACCESS_CODE_TTL_MS, generateAccessCode, hashAccessCode, type ConfirmBody, type RevisionSnapshot } from "../confirm";
import { DEMO_DOCTOR } from "../types";
import { getDb } from "./client";
import { generateDoses, type DoseFlag } from "../doses";
import { accessCodes, doseEvents, patients, prescriptions, revisions } from "./schema";

export class ConfirmConflict extends Error {}

export interface ConfirmResult { revisionId: string; version: number; fingerprint: string; code: string; expiresAt: Date; supersededVersion: number | null; doseCount: number; doseFlags: DoseFlag[] }

/**
 * Writes revision N (append-only), points the prescription at it (N-1 is thereby superseded; revision rows are
 * never touched), revokes every earlier code for this prescription and stores the new code hashed. One atomic batch.
 * Plaintext code is returned to the caller only; it is never stored or logged.
 */
export async function confirmPrescription(body: ConfirmBody, p: { fingerprint: string; snapshot: RevisionSnapshot; secret: string }): Promise<ConfirmResult> {
  const db = getDb();
  const rx = body.prescription, pt = body.patient;

  const [existing] = await db.select({ patientId: prescriptions.patientId }).from(prescriptions).where(eq(prescriptions.id, rx.id)).limit(1);
  if (existing && existing.patientId !== pt.id) throw new ConfirmConflict("Prescription belongs to a different patient.");
  const [last] = await db.select({ id: revisions.id, version: revisions.version }).from(revisions).where(eq(revisions.prescriptionId, rx.id)).orderBy(desc(revisions.version)).limit(1);
  const version = (last?.version ?? 0) + 1;
  const prior = await db.select({ id: revisions.id }).from(revisions).where(eq(revisions.prescriptionId, rx.id));

  const revisionId = randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ACCESS_CODE_TTL_MS);
  const gen = generateDoses(p.snapshot.draft.medicines, now);
  const patientRow = { name: pt.name, age: pt.age, sex: pt.sex, language: pt.language, phone: pt.phone, consent: pt.consent };
  const rxRow = {
    patientId: pt.id, status: "confirmed", source: rx.source, parser: rx.parser, transcriptRaw: rx.transcriptRaw, transcriptEdited: rx.transcriptEdited,
    draft: rx.draft, unplaced: rx.unplaced, parserNotes: rx.parserNotes, currentRevisionId: revisionId, updatedAt: now,
  };

  // Code collisions on the hash PK are ~1e-6; retry a few times with a fresh code.
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateAccessCode();
    try {
      const ops: Parameters<typeof db.batch>[0][number][] = [
        db.insert(patients).values({ id: pt.id, ...patientRow }).onConflictDoUpdate({ target: patients.id, set: patientRow }),
        db.insert(prescriptions).values({ id: rx.id, ...rxRow }).onConflictDoUpdate({ target: prescriptions.id, set: rxRow }),
        db.insert(revisions).values({ id: revisionId, prescriptionId: rx.id, version, snapshot: p.snapshot, fingerprint: p.fingerprint, doctorName: DEMO_DOCTOR.name, doctorLabel: DEMO_DOCTOR.label, confirmedAt: now }),
      ];
      if (prior.length) ops.push(db.update(accessCodes).set({ revokedAt: now }).where(and(inArray(accessCodes.revisionId, prior.map((r) => r.id)), isNull(accessCodes.revokedAt))));
      // Doses: older FUTURE pending doses are marked superseded (past ones stay as history) (status only; revisions untouched), then this revision's are inserted.
      ops.push(db.update(doseEvents).set({ status: "superseded", recordedAt: now }).where(and(eq(doseEvents.prescriptionId, rx.id), eq(doseEvents.status, "pending"), gt(doseEvents.scheduledAt, now))));
      if (gen.doses.length) ops.push(db.insert(doseEvents).values(gen.doses.map((d, i) => ({ id: `${revisionId}:${d.medicineId}:${i}`, prescriptionId: rx.id, medicineId: d.medicineId, scheduledAt: d.scheduledAt, status: "pending", recordedAt: now }))));
      ops.push(db.insert(accessCodes).values({ code: hashAccessCode(code, p.secret), revisionId, expiresAt }));
      await db.batch(ops as [(typeof ops)[number], ...(typeof ops)[number][]]);
      return { revisionId, version, fingerprint: p.fingerprint, code, expiresAt, supersededVersion: last?.version ?? null, doseCount: gen.doses.length, doseFlags: gen.flags };
    } catch (e) {
      const msg = String((e as { message?: string; cause?: { message?: string } })?.message ?? "") + String((e as { cause?: { message?: string } })?.cause?.message ?? "");
      if (msg.includes("access_codes_pkey")) continue; // hash collision: new code
      if (msg.includes("revisions_rx_version_uq")) throw new ConfirmConflict("Another confirmation was saved at the same time. Reload and try again.");
      throw e;
    }
  }
  throw new Error("Could not allocate an access code");
}
