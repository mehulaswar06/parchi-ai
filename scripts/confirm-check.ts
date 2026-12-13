import assert from "node:assert/strict";
import { ACCESS_CODE_TTL_MS, accessCodeSecret, generateAccessCode, hashAccessCode, prepareConfirmation } from "../lib/confirm";
import { parseTranscript } from "../lib/parser";
import { confirmCandidate, viewMatch } from "../lib/medicines/draftMatch";
import { applyForm } from "../lib/medicines/form";
import { fingerprint } from "../lib/validate";
import { SAMPLE_TRANSCRIPT } from "../lib/types";

const r = parseTranscript(SAMPLE_TRANSCRIPT);
const draft = structuredClone(r.draft);
draft.medicines.forEach((m) => { m.dose = m.dose ?? "1 tablet"; m.timing = m.timing ?? "After food"; });
// Round 3: the doctor confirms each catalogue match and the dose establishes the form (as in the review UI).
draft.medicines = draft.medicines.map((m) => applyForm(confirmCandidate(m, viewMatch(m).effective!.key), viewMatch(m).effective));
const mk = (d = draft, ack: string[] = r.unplaced.map((_, i) => `unplaced-${i}`)) => ({
  prescription: { id: "rx-1", source: "sample", parser: "deterministic", transcriptRaw: "a", transcriptEdited: "a", unplaced: r.unplaced, parserNotes: [], acknowledged: ack, draft: d },
  patient: { id: "p-1", name: "Test Patient", age: 30, sex: "F", language: "hi", phone: "", consent: true },
});

const ok = prepareConfirmation(mk());
assert.ok(ok.ok, JSON.stringify(ok));
if (ok.ok) {
  assert.equal(ok.fingerprint, fingerprint(draft));
  assert.ok(ok.snapshot.scripts.hi.speech.includes("एज़िथ्रोमाइसिन") || ok.snapshot.scripts.hi.speech.length > 20);
  assert.ok(ok.snapshot.scripts.mr.lines.length >= 3);
  // scripts must not leak unapproved review metadata
  assert.ok(!ok.snapshot.scripts.hi.speech.includes(draft.medicines[0].spoken) || draft.medicines[0].spoken === "");
}

// invalid: bad duration, unresolved blocker, junk payload
const bad = structuredClone(draft); bad.medicines[0].duration_days = -2;
assert.equal(prepareConfirmation(mk(bad)).ok, false);
const blocked = structuredClone(draft); blocked.medicines[0].dose = null;
assert.equal(prepareConfirmation(mk(blocked)).ok, false);
assert.equal(prepareConfirmation({ nope: 1 }).ok, false);

// access code
for (let i = 0; i < 200; i++) assert.match(generateAccessCode(), /^\d{6}$/);
const secret = accessCodeSecret({ PARCHI_SESSION_SECRET: "s" })!;
const h = hashAccessCode("123456", secret);
assert.match(h, /^[0-9a-f]{64}$/);
assert.notEqual(h, hashAccessCode("123457", secret));
assert.notEqual(h, hashAccessCode("123456", accessCodeSecret({ PARCHI_DOCTOR_PASSCODE: "p" })!));
assert.equal(accessCodeSecret({}), null);
assert.equal(ACCESS_CODE_TTL_MS, 604800000);
console.log("confirm-check OK");
