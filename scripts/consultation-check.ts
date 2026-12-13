/**
 * Consultation capture (parchi-ai-arf): diarized transcript -> turns, per-recording consent, symptom evidence
 * validation, and "only doctor-confirmed symptoms are signed". Offline, no network:  npm run test:consultation
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { prepareConfirmation } from "../lib/confirm";
import {
  CONSENT_NOTICE_VERSION, ConsentInputSchema, ConsultationSchema, buildConsent, confirmedSymptoms, evidenceResolves, renderTranscript, rolesProblem,
  validateSymptomExtraction, withConfirmedSymptomsOnly, wordsToTurns, type ScribeWord,
} from "../lib/consultation";
import { buildRevision, DraftStateSchema, PrescriptionCreateSchema } from "../lib/data/models";
import { parseTranscript } from "../lib/parser";
import { confirmCandidate, viewMatch } from "../lib/medicines/draftMatch";
import { applyForm } from "../lib/medicines/form";
import { blockers, fingerprint, validateDraft } from "../lib/validate";
import { SAMPLE_TRANSCRIPT, type ConsultationRecording, type DraftState, type SpeakerRole } from "../lib/types";

let n = 0;
const ok = (l: string) => { n++; console.log(`  ok ${String(n).padStart(2)}  ${l}`); };
const fx = (f: string) => JSON.parse(readFileSync(resolve(__dirname, "fixtures/consultation", f), "utf8"));

const scribe = fx("scribe-diarized.json") as { words: ScribeWord[] };
const roles: Record<string, SpeakerRole> = { speaker_0: "doctor", speaker_1: "patient" };
let counter = 0;
const newId = () => `s${++counter}`;

// ---- diarized words -> speaker turns
const turns = wordsToTurns(scribe.words);
assert.equal(turns.length, 5, "5 alternating turns");
assert.deepEqual(turns.map((t) => t.speakerId), ["speaker_0", "speaker_1", "speaker_0", "speaker_1", "speaker_0"]);
assert.equal(turns[1].text, "Doctor sahab, teen din se bukhar hai aur gale mein dard hai.");
assert.ok(!turns.some((t) => t.text.includes("(coughs)")), "audio events are dropped");
assert.ok(turns[1].start !== null && turns[1].end! > turns[1].start!, "timestamps kept");
assert.deepEqual(wordsToTurns([]), []);
ok("Scribe words[] with speaker_id merge into 5 speaker-separated turns; audio events dropped");

const noSpeaker = wordsToTurns([{ text: "hello", type: "word" }, { text: " ", type: "spacing" }, { text: "ji", type: "word" }]);
assert.equal(noSpeaker.length, 1);
assert.equal(noSpeaker[0].text, "hello ji");
ok("words without speaker_id stay one turn (speaker_unknown); doctor must still assign roles");

// ---- roles
assert.match(rolesProblem(turns, {})!, /Assign every speaker/);
assert.match(rolesProblem(turns, { speaker_0: "doctor", speaker_1: "other" })!, /patient/);
assert.match(rolesProblem(turns, { speaker_0: "patient", speaker_1: "other" })!, /doctor/);
assert.equal(rolesProblem(turns, roles), null);
assert.ok(renderTranscript(turns, roles).startsWith("Doctor: Namaste"));
ok("roles are assigned by the doctor: every speaker, one doctor, one patient required");

// ---- consent per recording
const consent = { recordingId: "rec-abc12345", grantedBy: "patient", grantedAt: "2026-12-13T10:00:00+05:30", noticeVersion: CONSENT_NOTICE_VERSION };
assert.ok(ConsentInputSchema.safeParse(consent).success);
for (const bad of [{}, { ...consent, grantedBy: "nurse" }, { ...consent, noticeVersion: "old" }, { ...consent, grantedAt: "yesterday" }, { ...consent, recordingId: "x" }, { ...consent, extra: 1 }])
  assert.ok(!ConsentInputSchema.safeParse(bad).success, JSON.stringify(bad));
const rc = buildConsent(ConsentInputSchema.parse(consent), "Dr. Demo");
assert.equal(rc.scope, "consultation_audio_transcription_and_symptom_extraction");
assert.equal(rc.recordedBy, "Dr. Demo");
ok("consent record needs recording id, who, when (ISO), notice version; malformed/old/extra rejected");

// ---- symptom extraction validation: evidence must be in the transcript
const good = validateSymptomExtraction(fx("model-output-good.json"), turns, roles, "rec-abc12345", newId);
assert.deepEqual(good.symptoms.map((s) => s.text), ["fever for 3 days", "sore throat", "headache at night"]);
assert.ok(good.symptoms.every((s) => s.status === "proposed" && s.origin === "extracted" && s.evidence.length >= 1));
assert.deepEqual(good.denied, ["cough"], "a denied symptom is not listed as a symptom");
assert.equal(good.symptoms[0].evidence[0].speaker, "patient");
assert.equal(good.discarded.length, 0);
ok("good model output -> 3 PROPOSED symptoms with patient-turn evidence; denied 'cough' not listed");

const bad = validateSymptomExtraction(fx("model-output-unsupported.json"), turns, roles, "rec-abc12345", newId);
assert.deepEqual(bad.symptoms.map((s) => s.text), ["fever"], "only the supported symptom survives; the case/punctuation-variant duplicate is merged");
assert.equal(bad.discarded.length, 4, "chest pain, vomiting, out-of-range turn, no-evidence are all dropped with a reason");
assert.ok(bad.discarded.some((d) => d.includes("chest pain")));
assert.ok(bad.discarded.some((d) => d.includes("vomiting") && d.includes("doctor")), "doctor's question is not a patient-reported symptom");
assert.ok(bad.discarded.some((d) => d.includes("tonsillitis")), "no evidence at all -> dropped (a diagnosis can't sneak in)");
ok("hallucinated quote, wrong turn, out-of-range turn, doctor-only mention, no evidence -> discarded with reasons");

assert.throws(() => validateSymptomExtraction({ symptoms: [{ text: "fever", presence: "maybe", evidence: [] }] }, turns, roles, null, newId), "schema violation rejected");
assert.throws(() => validateSymptomExtraction({ nope: 1 }, turns, roles, null, newId));
assert.equal(validateSymptomExtraction({ symptoms: [] }, turns, roles, null, newId).symptoms.length, 0);
ok("malformed model JSON throws; empty list is fine (nothing invented)");

const recording: ConsultationRecording = {
  recordingId: "rec-abc12345", consent: rc, turns, roles, durationSec: 12, languageCode: "hin", model: "scribe_v2_medical", diarized: true, startedAt: consent.grantedAt, audioStored: false,
};
assert.ok(good.symptoms.every((s) => evidenceResolves(s, [recording])));
assert.ok(!evidenceResolves({ ...good.symptoms[0], evidence: [{ turn: 1, speaker: "patient", quote: "kuch aur" }] }, [recording]));
assert.ok(!evidenceResolves(good.symptoms[0], []), "evidence with no saved recording does not resolve");
ok("stored evidence re-resolves against the saved turns (tamper check)");

// ---- persisted shapes accept the new fields (no audio)
assert.ok(ConsultationSchema.safeParse({ recordings: [recording] }).success);
assert.ok(!ConsultationSchema.safeParse({ recordings: [{ ...recording, audioStored: true }] }).success, "audio is never stored");
assert.ok(!ConsultationSchema.safeParse({ recordings: [{ ...recording, consent: { ...rc, recordingId: "rec-other000" } }] }).success, "consent must belong to its recording");

// ---- draft + confirmation
const r = parseTranscript(SAMPLE_TRANSCRIPT);
const base = structuredClone(r.draft);
base.medicines.forEach((m) => { m.dose = m.dose ?? "1 tablet"; m.timing = m.timing ?? "After food"; });
base.medicines = base.medicines.map((m) => applyForm(confirmCandidate(m, viewMatch(m).effective!.key), viewMatch(m).effective));
const ack = r.unplaced.map((_, i) => `unplaced-${i}`);
const draft = (symptoms: DraftState["symptoms"]): DraftState => ({ ...structuredClone(base), ...(symptoms && { symptoms }) });
const withSymptoms = draft(good.symptoms.map((s) => ({ ...s })));
const rx = (d: DraftState) => ({ draft: d, unplaced: r.unplaced, acknowledged: ack, parser: "deterministic" as const });

assert.ok(DraftStateSchema.safeParse(withSymptoms).success, "server draft schema accepts symptoms");
assert.ok(PrescriptionCreateSchema.shape.consultation, "create schema carries the consultation");

const unreviewed = blockers(validateDraft(rx(withSymptoms)));
assert.ok(unreviewed.some((b) => b.key === "symptoms-unreviewed"), "unreviewed symptoms block signing");
const reviewed = draft(withSymptoms.symptoms!.map((s, i) => ({ ...s, status: i === 2 ? ("proposed" as const) : ("confirmed" as const) })));
assert.ok(blockers(validateDraft(rx(reviewed))).some((b) => b.key === "symptoms-unreviewed"), "one still-proposed symptom still blocks");
ok("a draft with unreviewed (proposed) symptoms cannot be signed");

// doctor reviews: confirms 2, edits wording of one, removes the third, adds their own
const final = draft([
  { ...withSymptoms.symptoms![0], status: "confirmed" },
  { ...withSymptoms.symptoms![1], status: "confirmed", text: "throat pain" },
  { id: "d1", text: "body ache", status: "confirmed", origin: "doctor", recordingId: null, evidence: [] },
]);
assert.deepEqual(blockers(validateDraft(rx(final))), [], "no blockers after review");
assert.deepEqual(confirmedSymptoms(final).map((s) => s.text), ["fever for 3 days", "throat pain", "body ache"]);
ok("doctor can confirm, edit wording, remove, and add symptoms; then no blockers");

assert.notEqual(fingerprint(final), fingerprint(draft(undefined)), "signed symptoms change the fingerprint");
assert.equal(fingerprint(draft([])), fingerprint(draft(undefined)), "no confirmed symptoms: fingerprint identical to before this feature");
const edited = structuredClone(final); edited.symptoms![1].text = "throat ache";
assert.notEqual(fingerprint(edited), fingerprint(final), "editing a signed symptom invalidates the confirmation");
const proposedOnly = draft(good.symptoms.map((s) => ({ ...s })));
assert.equal(fingerprint(proposedOnly), fingerprint(draft(undefined)), "proposed symptoms are not signed content");
ok("fingerprint covers confirmed symptoms only (edit after signing -> re-confirm)");

const rev = buildRevision({ id: "rx-1", patientId: "p-1", draft: final }, { revision: 1, fingerprint: fingerprint(final), confirmedAt: "2026-12-13T10:30:00.000Z", doctorName: "Dr. Demo", doctorLabel: "demo", idempotencyKey: null });
assert.deepEqual(rev.symptoms!.map((s) => s.text), ["fever for 3 days", "throat pain", "body ache"]);
assert.ok(rev.symptoms![0].evidence[0].quote.includes("bukhar"), "revision keeps the evidence quote");
const mixed = draft([{ ...withSymptoms.symptoms![0], status: "confirmed" }, { ...withSymptoms.symptoms![1], status: "proposed" }]);
const revMixed = buildRevision({ id: "rx-1", patientId: "p-1", draft: mixed }, { revision: 1, fingerprint: "00000000", confirmedAt: "2026-12-13T10:30:00.000Z", doctorName: "d", doctorLabel: "d", idempotencyKey: null });
assert.deepEqual(revMixed.symptoms!.map((s) => s.text), ["fever for 3 days"], "revision snapshot: a proposed symptom is never included");
assert.deepEqual(withConfirmedSymptomsOnly(mixed).symptoms!.map((s) => s.text), ["fever for 3 days"]);
assert.equal(withConfirmedSymptomsOnly(draft(good.symptoms.map((s) => ({ ...s })))).symptoms, undefined);
assert.equal(mixed.symptoms!.length, 2, "input not mutated");
ok("approved revision contains ONLY doctor-confirmed symptoms (with evidence); input untouched");

// server-side confirm path
const body = (d: DraftState) => ({
  prescription: { id: "rx-1", source: "sample", parser: "deterministic", transcriptRaw: "a", transcriptEdited: "a", unplaced: r.unplaced, parserNotes: [], acknowledged: ack, draft: d },
  patient: { id: "p-1", name: "Test Patient", age: 30, sex: "F", language: "hi", phone: "", consent: true },
});
const okc = prepareConfirmation(body(final));
assert.ok(okc.ok, JSON.stringify(okc));
if (okc.ok) { assert.deepEqual(okc.snapshot.draft.symptoms!.map((s) => s.text), ["fever for 3 days", "throat pain", "body ache"]); assert.equal(okc.fingerprint, fingerprint(final)); }
const blocked = prepareConfirmation(body(withSymptoms));
assert.ok(!blocked.ok && /blockers/.test(blocked.error), "server refuses unreviewed symptoms too");
const noSym = prepareConfirmation(body(draft(undefined)));
assert.ok(noSym.ok && noSym.snapshot.draft.symptoms === undefined, "drafts without symptoms are unchanged");
ok("server confirm: snapshot keeps confirmed symptoms only; unreviewed ones are refused");

console.log(`\nconsultation-check: ${n} checks passed`);
