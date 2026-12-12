/**
 * Repository contract tests — identical assertions for every storage backend.
 *   npm run test:data                          in-memory backend (keyless, always runs)
 *   PARCHI_TEST_FIRESTORE=1 npm run test:data  also against real Firestore (ADC), in a throwaway test-* namespace
 *                                              that is deleted afterwards. Requires PARCHI_FIRESTORE_PROJECT_ID.
 */
import assert from "node:assert/strict";
import { MemoryBackend } from "../lib/data/backends/memory";
import { ParchiRepositories, type StorageBackend } from "../lib/data/repository";
import { newId, PatientInputSchema, PrescriptionCreateSchema, DraftPatchSchema, type PrescriptionCreate } from "../lib/data/models";
import { planConfirm } from "../lib/data/approval";
import { parseTranscript } from "../lib/parser";
import { fingerprint } from "../lib/validate";
import { SAMPLE_TRANSCRIPT } from "../lib/types";
import { confirmCandidate, viewMatch } from "../lib/medicines/draftMatch";

const key = () => newId("idem").replace("idem-", "k");

async function contract(label: string, makeBackend: () => StorageBackend) {
  const backend = makeBackend();
  const repos = new ParchiRepositories(backend);

  // ---- seed
  assert.equal(await repos.seedIfEmpty(), true);
  assert.equal(await repos.seedIfEmpty(), false, "seeding is one-time");
  const seeded = await repos.snapshot();
  assert.equal(seeded.patients.length, 3);
  assert.equal(seeded.revisions.length, 1, "seeded confirmed rx has revision 1");
  assert.equal(seeded.revisions[0].prescriptionId, "rx-seed-1");

  // 1-2. create + save synthetic patient
  const pid = newId("p");
  const input = PatientInputSchema.parse({ id: pid, name: "Meena Yadav (Synthetic)", age: 34, sex: "F", language: "mr", phone: "+91 90000 00042", consent: true, communicationConsent: true });
  const created = await repos.patients.upsert(input);
  assert.equal(created.id, pid);
  assert.ok(created.createdAt && created.updatedAt);

  // 3-4 / 12-13. survives a brand-new repository instance (fresh process / another session)
  const again = new ParchiRepositories(label === "memory" ? backend : makeBackend());
  const reloaded = await again.patients.get(pid);
  assert.equal(reloaded?.name, "Meena Yadav (Synthetic)");
  assert.equal(reloaded?.language, "mr");
  assert.equal(reloaded?.communicationConsent, true);

  // update keeps createdAt
  const updated = await repos.patients.upsert({ ...input, age: 35 });
  assert.equal(updated.createdAt, created.createdAt);
  assert.equal(updated.age, 35);

  // 5. create draft (idempotent on id)
  const parsed = parseTranscript(SAMPLE_TRANSCRIPT);
  const rxId = newId("rx");
  const createInput: PrescriptionCreate = PrescriptionCreateSchema.parse({
    id: rxId, patientId: pid, source: "sample", parser: "deterministic", transcriptRaw: SAMPLE_TRANSCRIPT, transcriptEdited: SAMPLE_TRANSCRIPT,
    draft: parsed.draft, unplaced: parsed.unplaced, parserNotes: parsed.notes,
  });
  const c1 = await repos.prescriptions.createDraft(createInput);
  assert.ok(c1.ok && c1.created && c1.rx.status === "draft" && c1.rx.revision === 0);
  const c2 = await repos.prescriptions.createDraft(createInput);
  assert.ok(c2.ok && !c2.created, "duplicate create returns the stored draft");
  const orphan = await repos.prescriptions.createDraft({ ...createInput, id: newId("rx"), patientId: "p-doesnotexist" });
  assert.ok(!orphan.ok && orphan.status === 404, "draft for unknown patient is refused");

  // 11a. invalid confirmation: blockers (dose not dictated) must be resolved first
  let rx = (await repos.prescriptions.get(rxId))!;
  const blocked = await repos.prescriptions.confirm(rxId, { expectedFingerprint: fingerprint(rx.draft), idempotencyKey: key() });
  assert.ok(!blocked.ok && blocked.status === 422 && blocked.code === "validation_failed" && (blocked.issues?.length ?? 0) >= 2);

  // resolve blockers through the draft API (doctor fills dose, confirms each catalogue match, acknowledges food timing)
  const fixed = structuredClone(rx.draft);
  fixed.medicines.forEach((m) => { m.dose = "1 tablet"; });
  fixed.medicines = fixed.medicines.map((m) => confirmCandidate(m, viewMatch(m).effective!.key));
  const ackKeys = fixed.medicines.filter((m) => !m.timing).map((m) => `${m.id}-timing`);
  const p1 = await repos.prescriptions.patchDraft(rxId, DraftPatchSchema.parse({ draft: fixed, acknowledged: ackKeys }));
  assert.ok(p1.ok);
  rx = (await repos.prescriptions.get(rxId))!;

  // 11b. stale confirmation: fingerprint of a different version is refused
  const stale = await repos.prescriptions.confirm(rxId, { expectedFingerprint: "00000000", idempotencyKey: key() });
  assert.ok(!stale.ok && stale.status === 409 && stale.code === "stale_content");
  // 11c. unknown prescription
  const missing = await repos.prescriptions.confirm("rx-doesnotexist", { expectedFingerprint: fingerprint(rx.draft), idempotencyKey: key() });
  assert.ok(!missing.ok && missing.status === 404);

  // 6-7. confirm -> revision 1 persisted with snapshot
  const k1 = key();
  const fp1 = fingerprint(rx.draft);
  const conf = await repos.prescriptions.confirm(rxId, { expectedFingerprint: fp1, idempotencyKey: k1 });
  assert.ok(conf.ok && !conf.idempotent, label + ": confirm failed " + JSON.stringify(!conf.ok && conf));
  assert.equal(conf.revision.revision, 1);
  assert.equal(conf.revision.status, "confirmed");
  assert.equal(conf.revision.fingerprint, fp1);
  assert.equal(conf.revision.medicines.length, 2);
  const pcm = conf.revision.medicines[0];
  assert.deepEqual([pcm.spokenName, pcm.dictatedName, pcm.verifiedName, pcm.ingredient, pcm.strength, pcm.dosageForm, pcm.doseQuantity, pcm.frequency, pcm.foodTiming, pcm.durationDays, pcm.verificationStatus],
    ["Paracetamol", "Paracetamol", "Paracetamol", "Paracetamol", "650 mg", "tablet", "1 tablet", "Three times a day (TDS)", "After food", 5, "catalog_match"]);
  assert.equal(pcm.dosageFormSource, "doctor_selected", "form established by the dose the doctor entered");
  assert.equal(pcm.catalogueRef?.key, "med:paracetamol");
  assert.equal(pcm.catalogueRef?.ingredients[0].rxcui, "161");
  assert.ok(pcm.catalogueRef?.sources.some((x) => x.kind === "jan_aushadhi" && x.identifier === "Drug Code 511"));
  assert.equal(pcm.quantity.totalLabel, "15 tablets");
  assert.equal(pcm.quantity.expression, "1 tablet × 3 times/day × 5 days = 15 tablets");
  assert.equal(conf.revision.medicines[1].quantity.totalLabel, "3 tablets"); // Azithromycin 1 × 1 × 3
  assert.ok(pcm.sourceTranscript.toLowerCase().includes("paracetamol"));
  assert.equal(pcm.route, null, "route is never inferred");
  assert.equal(conf.revision.followUp.afterDays, 5);
  const stored1 = (await again.prescriptions.get(rxId))!;
  assert.equal(stored1.status, "confirmed");
  assert.equal(stored1.revision, 1);
  assert.equal(stored1.confirmation?.revision, 1);
  assert.equal(stored1.confirmation?.fingerprint, fp1);

  // 11d. duplicate confirmation: same key, and a new key with unchanged content — both idempotent, no new revision
  const dupSameKey = await repos.prescriptions.confirm(rxId, { expectedFingerprint: fp1, idempotencyKey: k1 });
  assert.ok(dupSameKey.ok && dupSameKey.idempotent && dupSameKey.revision.revision === 1);
  const dupNewKey = await repos.prescriptions.confirm(rxId, { expectedFingerprint: fp1, idempotencyKey: key() });
  assert.ok(dupNewKey.ok && dupNewKey.idempotent && dupNewKey.revision.revision === 1);
  // concurrent double-click
  const [a, b] = await Promise.all([k1, k1].map((k) => repos.prescriptions.confirm(rxId, { expectedFingerprint: fp1, idempotencyKey: k })));
  assert.ok(a.ok && b.ok && a.revision.revision === 1 && b.revision.revision === 1);
  assert.equal((await repos.prescriptions.revisions(rxId)).length, 1, "exactly one revision after duplicate requests");

  // 5.6 associate patient audio with the approved revision (metadata only)
  const audio = await repos.prescriptions.attachPatientAudio(rxId, { revision: 1, fingerprint: fp1, language: "mr", model: "eleven_v3", voiceId: "test-voice", chars: 321 });
  assert.ok(audio.ok && audio.revision.patientAudio.mr?.storage === "device-only");
  const wrongAudio = await repos.prescriptions.attachPatientAudio(rxId, { revision: 2, fingerprint: fp1, language: "hi", model: "m", voiceId: "v", chars: 1 });
  assert.ok(!wrongAudio.ok && wrongAudio.status === 409);

  // 8-10. edit after confirmation -> old snapshot preserved & superseded; reconfirmation creates revision 2
  const edited = structuredClone(stored1.draft);
  edited.medicines[1].duration_days = 5; // "Azithromycin teen din nahi, paanch din"
  const change = { id: "chg1", at: new Date().toISOString(), medId: edited.medicines[1].id, field: "duration_days", before: "3 days", after: "5 days", via: "voice/text correction" as const, seen: false };
  const p2 = await repos.prescriptions.patchDraft(rxId, { draft: edited, changes: [...stored1.changes, change] });
  assert.ok(p2.ok && p2.rx.status === "draft" && p2.rx.confirmation === null && p2.rx.reconfirmRequired === true);
  let revs = await again.prescriptions.revisions(rxId);
  assert.equal(revs.length, 1);
  assert.equal(revs[0].status, "superseded");
  assert.equal(revs[0].supersededReason, "edited_after_confirmation");
  assert.equal(revs[0].medicines[1].durationDays, 3, "approved snapshot is never mutated");
  assert.equal(revs[0].patientAudio.mr?.model, "eleven_v3", "audio stays associated with its own revision");

  const audioAfterEdit = await repos.prescriptions.attachPatientAudio(rxId, { revision: 1, fingerprint: fp1, language: "hi", model: "m", voiceId: "v", chars: 1 });
  assert.ok(!audioAfterEdit.ok, "superseded revision cannot receive new outputs");
  const oldConfirm = await repos.prescriptions.confirm(rxId, { expectedFingerprint: fp1, idempotencyKey: key() });
  assert.ok(!oldConfirm.ok && oldConfirm.code === "stale_content", "confirming the old content is refused");

  const fp2 = fingerprint(edited);
  const conf2 = await repos.prescriptions.confirm(rxId, { expectedFingerprint: fp2, idempotencyKey: key() });
  assert.ok(conf2.ok && !conf2.idempotent && conf2.revision.revision === 2);
  revs = await again.prescriptions.revisions(rxId);
  assert.deepEqual(revs.map((r) => [r.revision, r.status]), [[1, "superseded"], [2, "confirmed"]]);
  assert.equal(revs[1].medicines[1].durationDays, 5);
  assert.equal(revs[0].medicines[1].quantity.totalLabel, "3 tablets", "old snapshot keeps its old quantity");
  assert.equal(revs[1].medicines[1].quantity.totalLabel, "5 tablets", "new revision recalculated");
  assert.deepEqual(revs[1].patientAudio, {}, "new revision starts without audio");
  const stored2 = (await again.prescriptions.get(rxId))!;
  assert.ok(stored2.changes.every((c) => c.seen));

  // explicit reopen + reconfirm with no content change -> revision 3 (audit trail), revision 2 superseded
  const ro = await repos.prescriptions.reopen(rxId);
  assert.ok(ro.ok && ro.rx.status === "draft");
  revs = await repos.prescriptions.revisions(rxId);
  assert.equal(revs.find((r) => r.revision === 2)?.supersededReason, "reopened_for_edit");
  const conf3 = await repos.prescriptions.confirm(rxId, { expectedFingerprint: fp2, idempotencyKey: key() });
  assert.ok(conf3.ok && conf3.revision.revision === 3);
  assert.equal((await repos.prescriptions.revisions(rxId)).filter((r) => r.status === "confirmed").length, 1, "only one active revision");

  // follow-up: attention opens one alert, resolved closes it
  await repos.prescriptions.setFollowUp(rxId, "attention");
  await repos.prescriptions.setFollowUp(rxId, "attention");
  let open = (await repos.alerts.list("open")).filter((x) => x.prescriptionId === rxId);
  assert.equal(open.length, 1);
  await repos.prescriptions.setFollowUp(rxId, "resolved");
  open = (await repos.alerts.list("open")).filter((x) => x.prescriptionId === rxId);
  assert.equal(open.length, 0);

  // patient responses
  const resp = await repos.responses.record({ doseEventId: null, patientId: pid, prescriptionId: rxId, response: "need_help", responseChannel: "simulated" });
  assert.ok(resp.ok && resp.alert?.reason === "need_help");
  assert.equal((await again.responses.listForPatient(pid)).length, 1);
  const badResp = await repos.responses.record({ doseEventId: null, patientId: "p-nobody", prescriptionId: null, response: "taken", responseChannel: "simulated" });
  assert.ok(!badResp.ok);

  // discard: hidden from lists, revisions retained, further edits refused
  await repos.prescriptions.discard(rxId);
  assert.ok(!(await repos.snapshot()).prescriptions.some((r) => r.id === rxId));
  assert.equal((await repos.prescriptions.revisions(rxId)).length, 3);
  const afterDiscard = await repos.prescriptions.patchDraft(rxId, { acknowledged: [] });
  assert.ok(!afterDiscard.ok);

  // reset restores seed only
  await repos.resetDemo();
  const reset = await repos.snapshot();
  assert.equal(reset.patients.length, 3);
  assert.equal(reset.revisions.length, 1);

  console.log(`DATA CONTRACT PASSED (${label})`);
  return backend;
}

// ---- input validation (server-side schemas)
assert.ok(!PatientInputSchema.safeParse({ id: "p-x1", name: "A", age: 30, sex: "F", language: "hi", phone: "", consent: true }).success, "name too short");
assert.ok(!PatientInputSchema.safeParse({ id: "../etc", name: "Asha", age: 30, sex: "F", language: "hi", phone: "", consent: true }).success, "bad id");
assert.ok(!PatientInputSchema.safeParse({ id: "p-abc1", name: "Asha", age: 300, sex: "F", language: "hi", phone: "", consent: true }).success, "bad age");
assert.ok(!DraftPatchSchema.safeParse({ status: "confirmed" }).success, "status is never client-writable");
assert.ok(!DraftPatchSchema.safeParse({ confirmation: { fingerprint: "x" } }).success, "confirmation is never client-writable");
// pure planner: legacy/unknown
assert.ok(!planConfirm(null, [], [], { expectedFingerprint: "00000000", idempotencyKey: "abcdefgh" }, new Date().toISOString()).ok);
console.log("DATA VALIDATION CHECKS PASSED");

async function main() {
  await contract("memory", () => new MemoryBackend());

  if (process.env.PARCHI_TEST_FIRESTORE === "1") {
    const projectId = process.env.PARCHI_FIRESTORE_PROJECT_ID;
    assert.ok(projectId, "PARCHI_FIRESTORE_PROJECT_ID is required for the Firestore contract run");
    const { Firestore } = await import("@google-cloud/firestore");
    const { FirestoreBackend } = await import("../lib/data/backends/firestore");
    const env = `test-${Date.now().toString(36)}`;
    // Two independent clients = two separate authorised application sessions against the same database.
    const mk = () => new FirestoreBackend(new Firestore({ projectId, ignoreUndefinedProperties: true }), env);
    const b = await contract(`firestore:${projectId}/${env}`, mk);
    await b.clear();
    console.log(`FIRESTORE TEST NAMESPACE ${env} DELETED`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
