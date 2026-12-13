/**
 * Postgres check for editing a confirmed prescription (parchi-ai-avi). Needs POSTGRES_DB_URL + PARCHI_REMINDER_REF_SECRET
 * (or the access-code secret) — synthetic data only; leaves one inert synthetic draft (revisions are append-only). Skips cleanly without a database.
 *   npx tsx --conditions=react-server --env-file=.env.local scripts/reopen-db-check.ts
 */
import assert from "node:assert/strict";
import { eq, inArray } from "drizzle-orm";
import { accessCodeSecret, hashAccessCode, prepareConfirmation } from "../lib/confirm";
import { parseTranscript } from "../lib/parser";
import { confirmCandidate, viewMatch } from "../lib/medicines/draftMatch";
import { applyForm } from "../lib/medicines/form";
import { SAMPLE_TRANSCRIPT } from "../lib/types";
import { getDb, isDbConfigured } from "../lib/db/client";
import { confirmPrescription } from "../lib/db/confirm";
import { lookupCode } from "../lib/db/inbound";
import { reopenPrescription } from "../lib/db/reopen";
import { accessCodes, doseEvents, prescriptions, revisions } from "../lib/db/schema";

async function main() {
  const secret = accessCodeSecret();
  if (!isDbConfigured() || !secret) { console.log("REOPEN DB CHECK SKIPPED (no database / secret)"); return; }
  const id = `rx-reopen-check-${Date.now()}`, pid = `p-reopen-check-${Date.now()}`;
  const r = parseTranscript(SAMPLE_TRANSCRIPT);
  const draft = structuredClone(r.draft);
  draft.medicines.forEach((m) => { m.dose = m.dose ?? "1 tablet"; m.timing = m.timing ?? "After food"; });
  draft.medicines = draft.medicines.map((m) => applyForm(confirmCandidate(m, viewMatch(m).effective!.key), viewMatch(m).effective));
  const body = (d: typeof draft) => ({
    prescription: { id, source: "sample", parser: "deterministic", transcriptRaw: "a", transcriptEdited: "a", unplaced: r.unplaced, parserNotes: [], acknowledged: r.unplaced.map((_, i) => `unplaced-${i}`), draft: d },
    patient: { id: pid, name: "Synthetic Reopen Check", age: 30, sex: "F", language: "hi", phone: "", consent: true },
  });
  const db = getDb();
  try {
    const p1 = prepareConfirmation(body(draft)); assert.ok(p1.ok && p1.body);
    const c1 = await confirmPrescription(p1.body!, { fingerprint: p1.fingerprint!, snapshot: p1.snapshot!, secret });
    assert.equal((await lookupCode(hashAccessCode(c1.code, secret)))?.current, true, "code live after confirmation");
    const [snap1] = await db.select({ snapshot: revisions.snapshot }).from(revisions).where(eq(revisions.id, c1.revisionId));

    assert.deepEqual(await reopenPrescription(id), { reopened: true });
    assert.deepEqual(await reopenPrescription(id), { reopened: false }, "idempotent");
    const look = await lookupCode(hashAccessCode(c1.code, secret));
    assert.equal(look?.current, false, "old code no longer serves the prescription while it is a draft");
    assert.ok(look?.revokedAt, "old code revoked");
    const [snapAfter] = await db.select({ snapshot: revisions.snapshot }).from(revisions).where(eq(revisions.id, c1.revisionId));
    assert.deepEqual(snapAfter.snapshot, snap1.snapshot, "approved revision row untouched");
    const pending = await db.select({ id: doseEvents.id }).from(doseEvents).where(eq(doseEvents.prescriptionId, id));
    const still = (await db.select({ s: doseEvents.status }).from(doseEvents).where(eq(doseEvents.prescriptionId, id))).filter((x) => x.s === "pending");
    assert.equal(still.length, 0, `pending doses superseded (${pending.length} total)`);

    const edited = structuredClone(draft); edited.medicines[0].duration_days = (edited.medicines[0].duration_days ?? 3) + 2;
    const p2 = prepareConfirmation(body(edited)); assert.ok(p2.ok && p2.body);
    const c2 = await confirmPrescription(p2.body!, { fingerprint: p2.fingerprint!, snapshot: p2.snapshot!, secret });
    assert.equal(c2.version, c1.version + 1); assert.equal(c2.supersededVersion, c1.version);
    assert.equal((await lookupCode(hashAccessCode(c2.code, secret)))?.current, true, "new code live after renewed confirmation");
    console.log("REOPEN DB CHECK PASSED (Postgres: reopen revokes code, keeps revision immutable, supersedes doses; reconfirm -> v2)");
  } finally {
    // Revisions are append-only (DB trigger), so the synthetic prescription/revision rows stay as history; make them inert:
    // no access codes, no doses, prescription back to draft (nothing patient-facing can serve them).
    const revs = await db.select({ id: revisions.id }).from(revisions).where(eq(revisions.prescriptionId, id));
    if (revs.length) await db.delete(accessCodes).where(inArray(accessCodes.revisionId, revs.map((x) => x.id)));
    await db.delete(doseEvents).where(eq(doseEvents.prescriptionId, id));
    await db.update(prescriptions).set({ status: "draft" }).where(eq(prescriptions.id, id));
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error(e instanceof assert.AssertionError ? e.message : (e as Error).name + ": " + (e as Error).message.slice(0, 300)); process.exit(1); });
