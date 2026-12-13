import assert from "node:assert/strict";
import { greetingTwiml, silentHangupTwiml } from "../lib/calls/twiml";
import { DOSE_STATUS_FOR, EVENT_FOR, cleanSpoken, decideReminder, isOpenDose, reminderAckText, reminderAckTwiml, reminderPromptTwiml, reminderRetryText, reminderStepUrl, reminderText, revisionIdOfDose, MAX_REMINDER_ATTEMPTS, REMINDER_STAGES } from "../lib/calls/reminder";

const base = "https://example.test";
const confirmUrl = reminderStepUrl(base, "k1", "confirm", "hi");
assert.equal(confirmUrl, "https://example.test/api/calls/remind-gather?k=k1&step=confirm&l=hi");

// 1. Nothing health-related before press 1 (greeting reused from the gate, pointing at the reminder webhook).
const health = /(medicine|medication|tablet|capsule|syrup|dose|reminder|prescription|doctor|clinic|health|illness|दवा|दवाई|गोली|खुराक|डॉक्टर|बीमार|औषध|गोळी)/i;
for (const t of [greetingTwiml(confirmUrl), silentHangupTwiml()]) {
  assert.ok(!health.test(t), `health term pre-press-1: ${t.match(health)?.[0]}`);
  assert.ok(!/Paracetamol/i.test(t));
}
assert.ok(greetingTwiml(confirmUrl).includes("step=confirm"));

// 2. Confirm gate: only 1 reveals the reminder; everything else is no_response and never a dose report.
assert.deepEqual(decideReminder("confirm", "1", 0), { kind: "remind" });
for (const d of ["2", "3", "0", "*"]) assert.deepEqual(decideReminder("confirm", d, 0), { kind: "no_response", reason: "not_confirmed" });
for (const d of [null, undefined, "", " "]) assert.deepEqual(decideReminder("confirm", d, 0), { kind: "no_response", reason: "no_input" });

// 3. Answer step: explicit digits only. Silence / invalid never reports taken.
assert.deepEqual(decideReminder("answer", "1", 0), { kind: "report", outcome: "taken" });
assert.deepEqual(decideReminder("answer", "2", 0), { kind: "report", outcome: "not_taken" });
assert.deepEqual(decideReminder("answer", "3", 0), { kind: "report", outcome: "help" });
assert.deepEqual(decideReminder("answer", null, 0), { kind: "goodbye", reason: "no_input" });
assert.deepEqual(decideReminder("answer", "9", 0), { kind: "reprompt" });
assert.deepEqual(decideReminder("answer", "9", MAX_REMINDER_ATTEMPTS - 1), { kind: "goodbye", reason: "too_many_invalid" });
// Answered-only never marks taken: no non-"1"-at-answer-step decision yields outcome taken, and the confirm step never yields a report.
for (const step of ["confirm", "answer"] as const) for (const d of [null, "", "0", "2", "3", "5", "*", "#"]) {
  const r = decideReminder(step, d, 0);
  if (!(step === "answer" && d === "1")) assert.ok(!(r.kind === "report" && r.outcome === "taken"));
  if (step === "confirm") assert.notEqual(r.kind, "report");
}
assert.deepEqual(REMINDER_STAGES.answer, ["confirmed"]); // the answer step needs a recorded press-1 first
assert.ok(!REMINDER_STAGES.confirm.includes("confirmed"));

// 4. Status/event mapping and open-dose gate.
assert.deepEqual(DOSE_STATUS_FOR, { taken: "reported_taken", not_taken: "reported_not_taken", help: "help_requested" });
assert.deepEqual(EVENT_FOR, { taken: "dose_reported_taken", not_taken: "dose_reported_not_taken", help: "assistance_requested" });
assert.ok(isOpenDose("pending") && isOpenDose("no_response"));
for (const s of ["superseded", "reported_taken", "reported_not_taken", "help_requested", "taken", null, undefined]) assert.ok(!isOpenDose(s as string));

// 5. Reminder text uses only name + dose, cleaned; XML-safe.
const t = reminderText("hi", { name: "Paracetamol <b>", dose: "1 tablet" });
assert.ok(t.includes("Paracetamol") && t.includes("1 tablet") && !t.includes("<"));
assert.ok(reminderText("mr", { name: "Amoxicillin", dose: null }).includes("Amoxicillin"));
assert.ok(reminderRetryText("hi", { name: "X", dose: null }).includes("X"));
assert.equal(cleanSpoken("a\n\tb".repeat(40)).length <= 60, true);
const p = reminderPromptTwiml(t, reminderStepUrl(base, "k1", "answer", "hi"));
assert.ok(p.includes('numDigits="1"') && p.includes("step=answer") && !/<Play/.test(p) && !p.includes("<b>"));
assert.ok(reminderAckTwiml(reminderAckText("hi", "taken")).includes("<Hangup/>"));

// 6. dose id parsing (revision id is the first segment).
assert.equal(revisionIdOfDose("rev-1:med-9:3"), "rev-1");

console.log("reminder-check: ok");
