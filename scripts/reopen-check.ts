/**
 * Round 3 · smart updates — edit after confirmation (parchi-ai-avi): reopen as draft with change preview, immutable old
 * revision, future schedules superseded (past kept), old audio invalidated, renewed confirmation, outputs only from the
 * new revision, server-side confirmation payload.
 *   npm run test:reopen                                   in-memory repository + browser-local plans (offline)
 *   PARCHI_TEST_POSTGRES=1 POSTGRES_DB_URL=...            also against real Postgres (throwaway test-* namespace)
 */
import assert from "node:assert/strict";
import { prepareConfirmation } from "../lib/confirm";
import { planAudioRef, planConfirm, planDraftPatch, planReopen } from "../lib/data/approval";
import { MemoryBackend } from "../lib/data/backends/memory";
import { newId, type PrescriptionRevision } from "../lib/data/models";
import { baselineRevision, diffAgainstRevision } from "../lib/data/revisionDiff";
import { ParchiRepositories, type StorageBackend } from "../lib/data/repository";
import { applyEditOperations } from "../lib/edit/operations";
import { parseMedicineEdit } from "../lib/edit/medicineEdit";
import { confirmCandidate, viewMatch } from "../lib/medicines/draftMatch";
import { parseTranscript } from "../lib/parser";
import type { DraftState, Prescription } from "../lib/types";
import { blockers, fingerprint, validateDraft } from "../lib/validate";

let n = 0;
const ok = (l: string) => { n++; console.log(`  ok ${String(n).padStart(2)}  ${l}`); };
const T0 = "2026-12-13T02:00:00.000Z"; // 07:30 IST
const T_MID = "2026-12-13T14:30:00.000Z"; // 20:00 IST: morning doses are past, evening/next-day ones are future
const key = () => newId("k").slice(2);

/** A draft the doctor could confirm: every line's catalogue match confirmed, timings set. */
function draftOf(text: string): DraftState {
  const d = parseTranscript(text).draft;
  d.medicines = d.medicines.map((m) => ({ ...(viewMatch(m).effective ? confirmCandidate(m, viewMatch(m).effective!.key) : { ...m, nameVerified: true }), timing: m.timing ?? "After food" }));
  return d;
}
const resolve = (d: DraftState): DraftState => ({ ...d, medicines: d.medicines.map((m) => (viewMatch(m).effective && viewMatch(m).decision !== "confirmed" ? confirmCandidate(m, viewMatch(m).effective!.key) : m)) });
const clean = (d: DraftState) => blockers(validateDraft({ draft: d, unplaced: [], acknowledged: [], parser: "deterministic" })).length === 0;
const TEXT = "Paracetamol 650 mg ek tablet din mein do baar, do din tak. Cetirizine 10 mg ek goli raat ko, teen din.";
const frozen = (r: PrescriptionRevision) => JSON.stringify({ ...r, status: null, supersededAt: null, supersededReason: null, patientAudio: null, updatedAt: null });

async function contract(label: string, mk: () => StorageBackend) {
  let clock = T0;
  const backend = mk();
  const repos = new ParchiRepositories(backend, () => clock);
  const pid = newId("p");
  await repos.patients.upsert({ id: pid, name: "Edit Patient (Synthetic)", age: 40, sex: "F", language: "hi", phone: "+91 90000 00077", consent: true, communicationConsent: true });
  const rxId = newId("rx");
  const draft = draftOf(TEXT);
  assert.ok(clean(draft), JSON.stringify(blockers(validateDraft({ draft, unplaced: [], acknowledged: [], parser: "deterministic" }))));
  assert.ok((await repos.prescriptions.createDraft({ id: rxId, patientId: pid, source: "typed", parser: "deterministic", transcriptRaw: "x", transcriptEdited: "x", draft, unplaced: [], parserNotes: [] })).ok);
  const c1 = await repos.prescriptions.confirm(rxId, { expectedFingerprint: fingerprint(draft), idempotencyKey: key() });
  assert.ok(c1.ok && c1.revision.revision === 1);
  const rev1Before = (await repos.prescriptions.revisions(rxId))[0];
  const rev1Frozen = frozen(rev1Before);

  // accept both reminder schedules, attach audio to revision 1
  const scheds1 = await repos.schedules.list(rxId);
  assert.equal(scheds1.length, 2);
  for (const s of scheds1) assert.ok((await repos.schedules.accept(s.id, {})).ok);
  const ev1 = await repos.schedules.events(rxId);
  assert.ok(ev1.length > 0);
  const fp1 = fingerprint(draft);
  assert.ok((await repos.prescriptions.attachPatientAudio(rxId, { revision: 1, fingerprint: fp1, language: "hi", model: "m", voiceId: "v", chars: 10 })).ok);

  // time passes: some events are in the past
  clock = T_MID;
  const past = ev1.filter((e) => Date.parse(e.scheduledAt) <= Date.parse(T_MID));
  const future = ev1.filter((e) => Date.parse(e.scheduledAt) > Date.parse(T_MID));
  assert.ok(past.length > 0 && future.length > 0, "fixture has past and future events");

  // doctor edits the CONFIRMED prescription: three operations (update + add + remove) -> one proposed draft
  const rx0 = (await repos.prescriptions.get(rxId))!;
  assert.equal(rx0.status, "confirmed");
  const [pcm, cet] = rx0.draft.medicines;
  const add = parseMedicineEdit("Add Amoxicillin 500 mg ek capsule teen baar saat din", rx0.draft, { newId: () => "med-amox1" });
  assert.ok(add && add.ok);
  const edited = applyEditOperations(rx0.draft, [
    { operation: "UPDATE_MEDICINE", targetMedicineId: pcm.id, fieldChanges: [{ field: "duration_days", value: 5 }] },
    ...(add && add.ok ? [add.operation] : []),
    { operation: "REMOVE_MEDICINE", targetMedicineId: cet.id, confirmed: true },
  ]);
  const newDraft = resolve(edited.draft);
  assert.ok(clean(newDraft));
  const patch = await repos.prescriptions.patchDraft(rxId, { draft: newDraft });
  assert.ok(patch.ok);
  const rx1 = (await repos.prescriptions.get(rxId))!;

  // reopened as an editable draft, confirmation dropped, renewed confirmation required
  assert.equal(rx1.status, "draft"); assert.equal(rx1.confirmation, null); assert.equal(rx1.reconfirmRequired, true);
  // old approved revision byte-for-byte unchanged apart from lifecycle fields
  const revs = await repos.prescriptions.revisions(rxId);
  assert.equal(revs.length, 1); assert.equal(revs[0].status, "superseded"); assert.equal(revs[0].supersededReason, "edited_after_confirmation");
  assert.equal(frozen(revs[0]), rev1Frozen, "approved snapshot is immutable");
  // change preview against the approved revision
  const diff = diffAgainstRevision(baselineRevision(revs)!, rx1.draft);
  assert.equal(diff.baselineRevision, 1);
  assert.deepEqual(diff.medicines.map((c) => c.kind).sort(), ["added", "changed", "removed"]);
  const ch = diff.medicines.find((c) => c.kind === "changed")!;
  assert.equal(ch.medicineId, pcm.id); assert.deepEqual(ch.diffs.map((d) => [d.field, d.before, d.after]), [["duration_days", "2 days", "5 days"]]);
  assert.deepEqual(ch.quantity, { before: "4 tablets", after: "10 tablets" }, "quantity recalculated");
  assert.equal(diff.medicines.find((c) => c.kind === "added")!.medicineId, "med-amox1");
  assert.equal(diffAgainstRevision(baselineRevision(revs)!, rev1Draft(revs[0], rx0.draft)).unchanged, true);

  // future events/schedules of the old revision superseded; past events kept
  const scheds2 = await repos.schedules.list(rxId);
  assert.ok(scheds2.filter((s) => s.prescriptionRevision === 1).every((s) => s.status === "superseded"));
  const ev2 = await repos.schedules.events(rxId);
  for (const e of past) assert.equal(ev2.find((x) => x.id === e.id)!.status, e.status, "past event kept unchanged");
  for (const e of future) assert.equal(ev2.find((x) => x.id === e.id)!.status, "superseded", "future event superseded");
  // nothing dispatches for the old revision
  const due = await repos.dispatch.processDue({ channel: "whatsapp" });
  assert.equal(due.prepared.length, 0);

  // audio invalidated: cannot be (re)attached to the old revision, nor to anything while unconfirmed
  const stale = await repos.prescriptions.attachPatientAudio(rxId, { revision: 1, fingerprint: fp1, language: "mr", model: "m", voiceId: "v", chars: 1 });
  assert.ok(!stale.ok && stale.code === "revision_not_active");
  // reminders cannot be accepted/proposed for a draft
  assert.ok(!(await repos.schedules.propose(rxId)).ok);
  assert.ok(!(await repos.schedules.accept(scheds1[0].id, {})).ok);
  // a stale doctor review (fingerprint of the OLD content) cannot confirm
  const staleConfirm = await repos.prescriptions.confirm(rxId, { expectedFingerprint: fp1, idempotencyKey: key() });
  assert.ok(!staleConfirm.ok && staleConfirm.code === "stale_content");

  // server-side confirmation payload: scripts are built only from the NEW draft
  const prepared = prepareConfirmation({
    prescription: { id: rxId, source: "typed", parser: "deterministic", transcriptRaw: "x", transcriptEdited: "x", unplaced: [], parserNotes: [], acknowledged: rx1.acknowledged, draft: rx1.draft },
    patient: { id: pid, name: "Edit Patient (Synthetic)", age: 40, sex: "F", language: "hi", phone: "", consent: true },
  });
  assert.ok(prepared.ok, JSON.stringify(prepared));
  if (prepared.ok) {
    assert.equal(prepared.fingerprint, fingerprint(rx1.draft)); assert.notEqual(prepared.fingerprint, fp1);
    assert.ok(prepared.snapshot.draft.medicines.some((m) => m.id === "med-amox1") && !prepared.snapshot.draft.medicines.some((m) => m.id === cet.id));
    for (const lang of ["hi", "mr"] as const) assert.ok(prepared.snapshot.scripts[lang].speech.length > 20);
  }
  // an unresolved edit cannot be confirmed server-side either (blockers)
  const bad = structuredClone(rx1.draft); bad.medicines[bad.medicines.length - 1].dose = null;
  assert.equal(prepareConfirmation({ prescription: { id: rxId, source: "typed", parser: "deterministic", transcriptRaw: "x", transcriptEdited: "x", unplaced: [], parserNotes: [], acknowledged: [], draft: bad }, patient: { id: pid, name: "P", age: 40, sex: "F", language: "hi", phone: "", consent: true } }).ok, false);

  // renewed confirmation -> revision 2; outputs only from revision 2
  clock = "2026-12-13T14:35:00.000Z";
  const c2 = await repos.prescriptions.confirm(rxId, { expectedFingerprint: fingerprint(rx1.draft), idempotencyKey: key() });
  assert.ok(c2.ok && c2.revision.revision === 2 && c2.revision.status === "confirmed");
  assert.deepEqual(c2.revision.medicines.map((m) => m.id), rx1.draft.medicines.map((m) => m.id));
  assert.equal(c2.revision.medicines.find((m) => m.id === pcm.id)!.quantity.totalLabel, "10 tablets");
  const scheds3 = await repos.schedules.list(rxId);
  const r2 = scheds3.filter((s) => s.prescriptionRevision === 2);
  assert.deepEqual(r2.map((s) => s.medicineId).sort(), rx1.draft.medicines.map((m) => m.id).sort(), "proposals only from the new revision's lines");
  assert.ok(!r2.some((s) => s.medicineId === cet.id));
  assert.equal((await repos.prescriptions.revisions(rxId))[0].status, "superseded");
  assert.equal(frozen((await repos.prescriptions.revisions(rxId))[0]), rev1Frozen, "rev 1 still unchanged after renewed confirmation");
  assert.deepEqual((await repos.prescriptions.revisions(rxId))[1].patientAudio, {}, "new revision starts with no audio");
  assert.ok((await repos.prescriptions.attachPatientAudio(rxId, { revision: 2, fingerprint: fingerprint(rx1.draft), language: "hi", model: "m", voiceId: "v", chars: 5 })).ok);

  // explicit reopen (no edit yet) also withdraws approval and keeps history
  const re = await repos.prescriptions.reopen(rxId);
  assert.ok(re.ok && re.rx.status === "draft");
  const revs3 = await repos.prescriptions.revisions(rxId);
  assert.ok(revs3.every((r) => r.status === "superseded") && revs3[1].supersededReason === "reopened_for_edit");
  assert.ok(!(await repos.prescriptions.attachPatientAudio(rxId, { revision: 2, fingerprint: fingerprint(rx1.draft), language: "mr", model: "m", voiceId: "v", chars: 5 })).ok);
  console.log(`REOPEN REPOSITORY CONTRACT PASSED (${label})`);
  return backend;
}
const rev1Draft = (r: PrescriptionRevision, d: DraftState): DraftState => ({ ...d, medicines: d.medicines.filter((m) => r.medicines.some((x) => x.id === m.id)) });

/** The browser-only path runs the same pure plans the store uses (no repository). */
function browserOnly() {
  const draft = draftOf(TEXT);
  const rxBase: Prescription = {
    id: "rx-browser", patientId: "p-b", createdAt: T0, updatedAt: T0, status: "draft", source: "typed", parser: "deterministic", transcriptRaw: "x", transcriptEdited: "x", draft,
    unplaced: [], parserNotes: [], acknowledged: [], changes: [], confirmation: null, followUp: { status: "none", at: null }, revision: 0,
  };
  const c = planConfirm(rxBase, [], [], { expectedFingerprint: fingerprint(draft), idempotencyKey: "k1" }, T0, []);
  assert.ok(c.ok && c.writes.rx);
  if (!c.ok || !c.writes.rx) throw new Error();
  const rx = c.writes.rx; const revs = c.writes.revisions; const scheds = c.writes.schedules;
  assert.equal(scheds.length, 2);
  const next = draftOf(TEXT); next.medicines[0] = { ...next.medicines[0], duration_days: 7 };
  const p = planDraftPatch(rx, revs, [], { draft: next }, T_MID, scheds);
  assert.ok(p.ok);
  if (!p.ok) throw new Error();
  assert.equal(p.rx.status, "draft"); assert.equal(p.rx.confirmation, null);
  assert.equal(p.writes.revisions[0].status, "superseded");
  assert.ok(p.writes.schedules.every((s) => s.status === "superseded"));
  assert.equal(frozen(p.writes.revisions[0]), frozen(revs[0]));
  const audio = planAudioRef(p.rx, [p.writes.revisions[0]], { revision: 1, fingerprint: fingerprint(draft), language: "hi", model: "m", voiceId: "v", chars: 1 }, T_MID);
  assert.ok(!audio.ok);
  const cc = planConfirm(p.rx, [p.writes.revisions[0]], [], { expectedFingerprint: fingerprint(next), idempotencyKey: "k2" }, T_MID, p.writes.schedules);
  assert.ok(cc.ok && cc.revision.revision === 2 && cc.writes.schedules.every((s) => s.prescriptionRevision === 2));
  const re = planReopen(cc.ok ? cc.rx : null, cc.ok ? [...cc.writes.revisions] : [], [], T_MID, cc.ok ? cc.writes.schedules : []);
  assert.ok(re.ok && re.rx.status === "draft");
}

async function main() {
  browserOnly();
  ok("browser-only plans: edit supersedes revision + schedules, snapshot immutable, audio refused, renewed confirmation makes revision 2");
  await contract("memory", () => new MemoryBackend());
  ok("repository: update + add + remove on a confirmed prescription (preview, immutability, future-only supersession, audio, reconfirm, server payload)");
  if (process.env.PARCHI_TEST_POSTGRES === "1") {
    assert.ok(process.env.POSTGRES_DB_URL);
    const { PostgresBackend, parchiPool } = await import("../lib/data/backends/postgres");
    const env = `test-reopen-${Date.now().toString(36)}`;
    const b = await contract(`postgres:${env}`, () => new PostgresBackend(parchiPool(), env));
    await b.clear();
    await parchiPool().end();
    ok("same contract against real Postgres");
  }
  console.log(`REOPEN CHECKS PASSED (${n})`);
}
main().catch((e) => { console.error(e); process.exit(1); });
