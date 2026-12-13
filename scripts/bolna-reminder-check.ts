/** parchi-ai-ujy: Bolna reminder call -> dose response. In-memory repository, fake sender, no network. */
import assert from "node:assert/strict";
import { parseTranscript } from "../lib/parser";
import { newId } from "../lib/data/models";
import { confirmCandidate, viewMatch } from "../lib/medicines/draftMatch";
import { MemoryBackend } from "../lib/data/backends/memory";
import { ParchiRepositories } from "../lib/data/repository";
import { fingerprint } from "../lib/validate";
import { parseBolnaPayload } from "../lib/calls/bolnaPayload";
import { parseDoseAnswer, processBolnaReminderEnd } from "../lib/calls/bolnaReminder";

async function main() {
assert.equal(parseDoseAnswer({ dose_response: "taken" }), "taken");
assert.equal(parseDoseAnswer({ dose_response: " Not Taken " }), "not_taken");
assert.equal(parseDoseAnswer({ dose_response: "help" }), "need_help");
for (const bad of [{}, { dose_response: "yes" }, { dose_response: "haan le li" }, { dose_taken: "yes" }, { dose_response: "" }, { dose_response: "taken, but not_taken later" }]) assert.equal(parseDoseAnswer(bad), null);

let clock = "2026-12-13T00:00:00.000Z";
const repos = new ParchiRepositories(new MemoryBackend(), () => clock);
const pid = newId("p"), rxId = newId("rx");
await repos.patients.upsert({ id: pid, name: "Kiran Joshi (Synthetic)", age: 45, sex: "F", language: "hi", phone: "+91 90000 00077", consent: true, communicationConsent: true });
const d = parseTranscript("Paracetamol 650 mg ek tablet din mein do baar khane ke baad, teen din.").draft;
d.medicines = d.medicines.map((m) => confirmCandidate(m, viewMatch(m).effective!.key));
assert.ok((await repos.prescriptions.createDraft({ id: rxId, patientId: pid, source: "typed", parser: "deterministic", transcriptRaw: "x", transcriptEdited: "x", draft: d, unplaced: [], parserNotes: [] })).ok);
assert.ok((await repos.prescriptions.confirm(rxId, { expectedFingerprint: fingerprint(d), idempotencyKey: newId("k").slice(2) })).ok);
const acc = await repos.schedules.accept((await repos.schedules.list(rxId))[0].id, {}); assert.ok(acc.ok);
const [ev1, ev2] = acc.events;

// a due dose is prepared on the voice channel and "sent" (placed) through a fake Bolna sender; the dial carries no health data
clock = new Date(Date.parse(ev1.scheduledAt) + 5 * 60_000).toISOString();
assert.equal((await repos.dispatch.processDue({ channel: "voice" })).prepared.length, 1);
const placed: unknown[] = [];
const sent = await repos.dispatch.sendPrepared({ channel: "voice", send: async (m) => { placed.push(m); return { providerMessageId: "exec-1" }; } });
assert.equal(sent.sent, 1); assert.equal(placed.length, 1);
const att = (await repos.dispatch.attempts())[0]; assert.ok(att.channel === "voice" && att.status === "sent" && att.providerMessageId === "exec-1");
const end = (o: object) => parseBolnaPayload({ id: "exec-1", status: "completed", conversation_duration: 30, transcript: "assistant: dawai ka samay\nuser: haan", ...o })!;
const responses = async () => repos.responses.listForPatient(pid);

// 1. unknown execution is ignored
assert.equal(await processBolnaReminderEnd(repos, end({ id: "other" }), clock), "unknown_attempt");
// 2. in-progress: delivery only
assert.equal(await processBolnaReminderEnd(repos, end({ status: "in-progress" }), clock), "status_only");
assert.equal((await repos.dispatch.attempts())[0].status, "delivered");
// 3. ANSWERED + COMPLETED with transcript but no explicit answer: never a response
assert.equal(await processBolnaReminderEnd(repos, end({}), clock), "no_answer");
assert.equal(await processBolnaReminderEnd(repos, end({ extracted_data: { dose_response: "yes" } }), clock), "no_answer");
assert.equal(await processBolnaReminderEnd(repos, end({ extracted_data: { dose_taken: "taken" } }), clock), "no_answer");
assert.equal((await responses()).length, 0);
// 4. voicemail with an (impossible) answer is not a patient answer
assert.equal(await processBolnaReminderEnd(repos, end({ answered_by_voice_mail: true, extracted_data: { dose_response: "taken" } }), clock), "status_only");
// 5. unanswered / failed
for (const status of ["no-answer", "busy", "failed", "canceled"]) assert.equal(await processBolnaReminderEnd(repos, end({ status, extracted_data: { dose_response: "taken" } }), clock), "status_only");
assert.equal((await responses()).length, 0);
// 6. explicit taken -> one response, idempotent on redelivery
assert.equal(await processBolnaReminderEnd(repos, end({ extracted_data: { dose_response: "taken" } }), clock), "recorded");
assert.equal(await processBolnaReminderEnd(repos, end({ extracted_data: { dose_response: "taken" } }), clock), "duplicate");
let rs = await responses();
assert.deepEqual(rs.map((r) => [r.response, r.doseEventId, r.responseChannel, r.providerMessageId]), [["taken", ev1.id, "ivr", "exec-1"]]);
assert.equal((await repos.alerts.list("open")).length, 0);

// 7. second dose: not_taken and help (help opens one alert)
clock = new Date(Date.parse(ev2.scheduledAt) + 5 * 60_000).toISOString();
await repos.dispatch.processDue({ channel: "voice" });
await repos.dispatch.sendPrepared({ channel: "voice", send: async () => ({ providerMessageId: "exec-2" }) });
const end2 = (v: string, id = "exec-2") => parseBolnaPayload({ id, status: "completed", extracted_data: { dose_response: v } })!;
assert.equal(await processBolnaReminderEnd(repos, end2("help"), clock), "recorded");
assert.equal((await repos.alerts.list("open")).length, 1);
assert.deepEqual((await responses()).map((r) => r.response).sort(), ["need_help", "taken"]);
// the event bound by the execution id is the only one affected
assert.ok((await responses()).every((r) => [ev1.id, ev2.id].includes(r.doseEventId!)));
// no dose event is ever mutated to taken by a call
assert.ok((await repos.schedules.events(rxId)).every((e) => e.status !== ("taken" as string)));

// 8. consent withdrawn / superseded revision: answer rejected
const ev3 = acc.events[2];
assert.ok(ev3);
{
  clock = new Date(Date.parse(ev3.scheduledAt) + 5 * 60_000).toISOString();
  await repos.patients.upsert({ id: pid, name: "Kiran Joshi (Synthetic)", age: 45, sex: "F", language: "hi", phone: "+91 90000 00077", consent: true, communicationConsent: true });
  await repos.dispatch.processDue({ channel: "voice" });
  await repos.dispatch.sendPrepared({ channel: "voice", send: async () => ({ providerMessageId: "exec-3" }) });
  await repos.patients.upsert({ id: pid, name: "Kiran Joshi (Synthetic)", age: 45, sex: "F", language: "hi", phone: "+91 90000 00077", consent: true, communicationConsent: false });
  assert.equal(await processBolnaReminderEnd(repos, end2("taken", "exec-3"), clock), "rejected_consent");
  assert.equal((await responses()).length, 2);
}
console.log("bolna-reminder-check: all assertions passed");
}
main().catch((e) => { console.error(e); process.exit(1); });
