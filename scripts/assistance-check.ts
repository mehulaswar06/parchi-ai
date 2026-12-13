import assert from "node:assert/strict";
import { shapeAssistance, shapeDoses, summarizeAdherence, summarizeAdherenceByPrescription } from "../lib/activity";
import { decideBolnaHelp, patientText, shapeAssistanceQueue, type RawAssistanceRow } from "../lib/assistance";
import { detectEmergency, EMERGENCY_INSTRUCTION } from "../lib/emergency";

const at = (s: string) => new Date(`2026-12-12T${s}:00Z`);

// emergency keywords: detection only, English / Hinglish / Hindi / Marathi, one hit per category
const ids = (t: string) => detectEmergency(t).map((h) => h.id);
assert.deepEqual(ids("I have chest pain since morning"), ["chest_pain"]);
assert.deepEqual(ids("seene mein dard ho raha hai"), ["chest_pain"]);
assert.deepEqual(ids("मुझे सीने में दर्द है"), ["chest_pain"]);
assert.deepEqual(ids("I am breathless and can't breathe"), ["breathlessness"]);
assert.deepEqual(ids("सांस लेने में तकलीफ है"), ["breathlessness"]);
assert.deepEqual(ids("वो बेहोश हो गए"), ["fainting"]);
assert.deepEqual(ids("heavy bleeding and seizure"), ["seizure", "severe_bleeding"]);
assert.deepEqual(ids("took the tablet after lunch, feeling fine"), []);
assert.deepEqual(ids(""), []); assert.deepEqual(detectEmergency(null), []);
assert.ok(ids("no chest pain").includes("chest_pain")); // negation is never interpreted: false urgent beats a miss
assert.ok(EMERGENCY_INSTRUCTION.en.includes("108") && EMERGENCY_INSTRUCTION.en.includes("112") && EMERGENCY_INSTRUCTION.hi.includes("108"));

// Bolna call end -> help decision
assert.equal(patientText("assistant: if chest pain call 108\nuser: all fine").includes("chest"), false);
assert.equal(patientText("no prefixes chest pain").includes("chest"), true);
let d = decideBolnaHelp({ answers: { dose_taken: "yes" }, transcript: "assistant: Did you take it? If you have chest pain call 108.\nuser: haan le li" });
assert.deepEqual([d.raise, d.helpAsked, d.urgent], [false, false, false]); // the agent's own safety line must not raise anything
d = decideBolnaHelp({ answers: { needs_help: "Yes" }, transcript: null });
assert.deepEqual([d.raise, d.helpAsked, d.urgent], [true, true, false]);
d = decideBolnaHelp({ answers: { "Needs Help": "no" }, transcript: "user: nahi" });
assert.equal(d.raise, false);
d = decideBolnaHelp({ answers: {}, transcript: "assistant: kaise hain\nuser: mujhe seene mein dard hai" });
assert.deepEqual([d.raise, d.helpAsked, d.urgent, d.terms[0].label], [true, false, true, "chest pain"]);

// queue: urgent open first, then longest waiting, resolved last; transcript + recording flag, never the URL
const row = (id: string, time: string, o: Partial<RawAssistanceRow> = {}): RawAssistanceRow => ({ id, channel: "call", message: "m", status: "open", createdAt: at(time), resolvedAt: null, urgent: false, urgentTerms: null, callKey: null, prescriptionId: "rx", patientId: "p", patientName: "Asha", ...o });
const q = shapeAssistanceQueue(
  [row("old", "01:00"), row("new", "05:00"), row("urg-late", "06:00", { urgent: true, urgentTerms: "chest pain|breathlessness", callKey: "c1" }), row("urg-early", "02:00", { urgent: true, urgentTerms: "fainting" }), row("done", "00:30", { status: "resolved", resolvedAt: at("07:00"), urgent: true })],
  new Map([["c1", { transcript: "user: chest pain", summary: "s", answers: { needs_help: "yes" }, recordingUrl: "https://rec.example/secret.mp3" }]]), at("08:00"));
assert.deepEqual(q.items.map((i) => i.id), ["urg-early", "urg-late", "old", "new", "done"]);
assert.deepEqual([q.open, q.urgentOpen], [4, 2]);
const u = q.items.find((i) => i.id === "urg-late")!;
assert.deepEqual(u.emergencyTerms, ["chest pain", "breathlessness"]);
assert.equal(u.outcome?.transcript, "user: chest pain"); assert.equal(u.hasRecording, true);
assert.ok(!JSON.stringify(q).includes("secret.mp3"));
assert.equal(q.items.find((i) => i.id === "old")!.outcome, null);
assert.equal(shapeAssistanceQueue([row("x", "01:00", { patientName: null })], new Map()).items[0].patientName, "Unknown patient");

// the per-patient assistance list also puts urgent open requests first and drops urgency once resolved
const as = shapeAssistance([{ id: "a", channel: "call", message: null, status: "open", createdAt: at("05:00"), resolvedAt: null }, { id: "b", channel: "call", message: null, status: "open", createdAt: at("01:00"), resolvedAt: null, urgent: true }, { id: "c", channel: "call", message: null, status: "resolved", createdAt: at("09:00"), resolvedAt: at("10:00"), urgent: true }]);
assert.deepEqual(as.map((r) => [r.id, r.urgent]), [["b", true], ["a", false], ["c", false]]);

// adherence per prescription: counts add up to the overall summary and to the feed rows
const mk = (id: string, rx: string, time: string, status: string, med = "Paracetamol") => ({ id, prescriptionId: rx, medicineId: "m", scheduledAt: at(time), status, recordedAt: at("00:00"), medicineName: med, dose: "500 mg", current: status !== "superseded" });
const doses = shapeDoses([
  mk("a1", "rxA", "08:00", "reported_taken"), mk("a2", "rxA", "09:00", "reported_taken"), mk("a3", "rxA", "10:00", "reported_not_taken"), mk("a4", "rxA", "11:00", "no_response"), mk("a5", "rxA", "12:00", "help_requested"), mk("a6", "rxA", "23:00", "pending"),
  mk("b1", "rxB", "08:00", "taken", "Cetirizine"), mk("b2", "rxB", "09:00", "no_response", "Cetirizine"), mk("old", "rxB", "07:00", "superseded", "Old"),
  mk("c1", "rxC", "08:00", "superseded"),
]);
const now = at("15:00");
const rxs = [{ id: "rxA", createdAt: at("01:00") }, { id: "rxB", createdAt: at("02:00") }, { id: "rxC", createdAt: at("03:00") }, { id: "rxD", createdAt: at("04:00") }];
const by = summarizeAdherenceByPrescription(doses, rxs, now);
assert.deepEqual(by.map((r) => r.prescriptionId), ["rxB", "rxA"]); // newest first; no live doses (C, D) -> omitted
assert.deepEqual(by[1].counts, { taken: 2, missed: 1, noResponse: 1, help: 1, pending: 0, due: 5 });
assert.equal(by[1].takenPercent, 40);
assert.deepEqual(by[0].counts, { taken: 1, missed: 0, noResponse: 1, help: 0, pending: 0, due: 2 }); // legacy "taken" counts as taken
assert.deepEqual(by[0].medicines, ["Cetirizine"]);
const whole = summarizeAdherence(doses, now);
const sum = (k: "taken" | "missed" | "noResponse" | "help" | "due") => by.reduce((n, r) => n + r.counts[k], 0);
assert.deepEqual([sum("taken"), sum("missed"), sum("noResponse"), sum("help"), sum("due")], [whole.taken, whole.notTaken, whole.noResponse, whole.helpRequested, whole.due]);
// feed agreement: every counted dose is a row the feed shows with the matching label
for (const [k, label] of [["taken", "Taken"], ["missed", "Not taken"], ["noResponse", "No response"], ["help", "Asked for help"]] as const)
  assert.equal(sum(k), doses.filter((x) => x.label === label && x.status !== "superseded" && new Date(x.scheduledAt!) <= now).length, k);

console.log("assistance-check: ok");
