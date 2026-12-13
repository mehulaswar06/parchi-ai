/** parchi-ai-aad: end-of-course follow-up (WhatsApp + Bolna call). In-memory repository, fake senders, no network. */
import assert from "node:assert/strict";
import { parseTranscript } from "../lib/parser";
import { newId } from "../lib/data/models";
import { confirmCandidate, viewMatch } from "../lib/medicines/draftMatch";
import { MemoryBackend } from "../lib/data/backends/memory";
import { ParchiRepositories } from "../lib/data/repository";
import { fingerprint } from "../lib/validate";
import { parseBolnaPayload } from "../lib/calls/bolnaPayload";
import { processBolnaFollowUpEnd } from "../lib/calls/bolnaFollowUp";
import { processInboundMessage } from "../lib/whatsapp/process";
import { ReminderSendError } from "../lib/schedule/dispatch";
import { assistanceMessage, followUpId, isFollowUpRef, makeFollowUpRef, parseVoiceAnswers, readFollowUpRef, withAnswer, type FollowUpSender } from "../lib/schedule/followUp";
import { shapeFollowUps } from "../lib/followUps";

const SECRET = "s".repeat(40);
const PHONE = "+91 90000 00088";

async function main() {
  // ---- pure: answers are strict enums, "needs a doctor = yes" is sticky, refs are signed and short
  assert.deepEqual(withAnswer({}, "condition", " Better "), { condition: "better" });
  assert.equal(withAnswer({}, "condition", "fine, thanks"), null);
  assert.equal(withAnswer({}, "doctor", "maybe"), null);
  assert.deepEqual(withAnswer({ needsDoctor: true }, "doctor", "no"), { needsDoctor: true });
  assert.deepEqual(withAnswer({ needsDoctor: false }, "doctor", "yes"), { needsDoctor: true });
  assert.deepEqual(parseVoiceAnswers({ condition: "worse", needs_doctor: "Yes", took_regularly: "partly" }), { condition: "worse", needsDoctor: true, tookRegularly: "partly" });
  assert.deepEqual(parseVoiceAnswers({ condition: "I feel a bit tired", needs_doctor: "haan", took_regularly: "sometimes" }), {});
  const id = followUpId("rx-abcdefghij", 2);
  assert.match(id, /^cfu_[0-9a-f]{16}$/);
  const ref = makeFollowUpRef(id, "doctor", "yes", SECRET);
  assert.ok(ref.length < 100 && isFollowUpRef(ref));
  assert.deepEqual(readFollowUpRef(ref, SECRET), { id, q: "doctor", answer: "yes" });
  assert.equal(readFollowUpRef(ref, "x".repeat(40)), null);
  assert.equal(readFollowUpRef(ref.slice(0, -1) + (ref.endsWith("A") ? "B" : "A"), SECRET), null);
  assert.equal(readFollowUpRef(makeFollowUpRef(id, "condition", "yes", SECRET), SECRET), null); // answer not valid for that question

  // ---- course with a 2-day paracetamol schedule
  let clock = "2026-12-13T00:00:00.000Z";
  const repos = new ParchiRepositories(new MemoryBackend(), () => clock);
  const pid = newId("p"), rxId = newId("rx");
  const patient = { id: pid, name: "Meena Rao (Synthetic)", age: 50, sex: "F" as const, language: "hi" as const, phone: PHONE, consent: true, communicationConsent: true };
  await repos.patients.upsert(patient);
  const d = parseTranscript("Paracetamol 650 mg ek tablet din mein do baar khane ke baad, do din.").draft;
  d.medicines = d.medicines.map((m) => confirmCandidate(m, viewMatch(m).effective!.key));
  assert.ok((await repos.prescriptions.createDraft({ id: rxId, patientId: pid, source: "typed", parser: "deterministic", transcriptRaw: "x", transcriptEdited: "x", draft: d, unplaced: [], parserNotes: [] })).ok);
  assert.ok((await repos.prescriptions.confirm(rxId, { expectedFingerprint: fingerprint(d), idempotencyKey: newId("k").slice(2) })).ok);
  const acc = await repos.schedules.accept((await repos.schedules.list(rxId))[0].id, {}); assert.ok(acc.ok);
  const last = acc.events.at(-1)!;

  // mid-course: nothing to follow up
  clock = new Date(Date.parse(acc.events[0].scheduledAt) + 60_000).toISOString();
  await repos.dispatch.processDue();
  assert.deepEqual(await repos.followUps.prepareDue(), { prepared: 0, checked: 0 });

  // course ends: schedule completes, exactly one follow-up is prepared, however often the worker runs
  clock = new Date(Date.parse(last.scheduledAt) + 60_000).toISOString();
  assert.equal((await repos.dispatch.processDue()).completedSchedules, 1);
  assert.equal((await repos.followUps.prepareDue()).prepared, 1);
  assert.equal((await repos.followUps.prepareDue()).prepared, 0);
  assert.equal((await repos.followUps.list()).length, 1);
  clock = new Date(Date.parse(clock) + 3600_000).toISOString();
  assert.equal((await repos.followUps.prepareDue()).prepared, 0);
  let f = (await repos.followUps.list())[0];
  assert.equal(f.id, followUpId(rxId, 1));

  // ---- sending: claim-before-send, once each, concurrent workers cannot duplicate
  const sentWa: { key: string; to: string }[] = [], placed: unknown[] = [];
  let claimedWhileSending = "";
  const wa: FollowUpSender = { channel: "whatsapp", send: async (m) => { sentWa.push({ key: m.attemptKey, to: m.to }); claimedWhileSending = (await repos.followUps.get(m.followUpId))!.attempts[m.attemptKey].status; return { providerMessageId: `wamid-${m.attemptKey}` }; } };
  const voice: FollowUpSender = { channel: "voice", send: async (m) => { placed.push(m); return { providerMessageId: "exec-fu-1" }; } };
  const [a, b] = await Promise.all([repos.followUps.sendPrepared(wa), repos.followUps.sendPrepared(wa)]);
  assert.equal(a.sent + b.sent, 3); assert.equal(sentWa.length, 3);
  assert.equal(claimedWhileSending, "sending"); // claimed (committed) before the provider was called
  assert.deepEqual(sentWa.map((s) => s.key).sort(), ["wa_condition", "wa_doctor", "wa_meds"]);
  assert.equal((await repos.followUps.sendPrepared(wa)).considered, 0);
  assert.equal((await repos.followUps.sendPrepared(voice)).sent, 1);
  assert.equal((await repos.followUps.sendPrepared(voice)).considered, 0);
  const outbound = JSON.stringify([...placed, sentWa]);
  assert.ok(!/paracetamol/i.test(outbound), "outbound carries no medicine names");

  // ---- WhatsApp answers
  const press = (msgId: string, q: "condition" | "doctor" | "meds", answer: string, from = "919000000088", signWith = SECRET) =>
    processInboundMessage(repos, { kind: "button", id: msgId, from, timestamp: null, payload: makeFollowUpRef(f.id, q, answer, signWith), contextId: null }, { secret: SECRET, now: clock });
  assert.equal((await press("m0", "condition", "better", "919000000099")).processingStatus, "rejected_wrong_patient");
  assert.equal((await press("m0b", "condition", "better", "919000000088", "y".repeat(40))).processingStatus, "rejected_invalid_reference");
  assert.equal((await repos.followUps.get(f.id))!.answeredAt.whatsapp, null);
  let o = await press("m1", "condition", "same"); assert.equal(o.processingStatus, "response_recorded"); assert.equal(o.followUpNeedsDoctor, undefined);
  assert.equal((await press("m1", "condition", "same")).duplicate, true); // Meta retry
  o = await press("m2", "meds", "partly"); assert.equal(o.followUpNeedsDoctor, undefined);
  assert.deepEqual((await repos.followUps.get(f.id))!.answers.whatsapp, { condition: "same", tookRegularly: "partly" });
  assert.equal((await repos.alerts.list("open")).length, 0);
  o = await press("m3", "doctor", "no");
  assert.equal((await repos.alerts.list("open")).length, 0);
  o = await press("m4", "doctor", "yes");
  assert.equal(o.followUpNeedsDoctor, f.id);
  let alerts = await repos.alerts.list("open"); assert.equal(alerts.length, 1); assert.equal(alerts[0].reason, "patient_reported_attention");
  await press("m5", "doctor", "no"); // a later "no" does not retract it, nor open a second alert
  f = (await repos.followUps.get(f.id))!;
  assert.deepEqual(f.answers.whatsapp, { condition: "same", tookRegularly: "partly", needsDoctor: true }); assert.equal(f.status, "needs_doctor");
  assert.equal((await repos.alerts.list("open")).length, 1);
  assert.deepEqual((await repos.followUps.pendingAssistance()).map((x) => x.id), [f.id]);
  assert.match(assistanceMessage(f), /need a doctor/);
  await repos.followUps.markAssistanceRaised(f.id);
  assert.equal((await repos.followUps.pendingAssistance()).length, 0);
  // answering never touches adherence
  assert.equal((await repos.responses.listForPatient(pid)).length, 0);

  // ---- Bolna call answers (bound by execution id only)
  const end = (o: object) => parseBolnaPayload({ id: "exec-fu-1", status: "completed", conversation_duration: 40, transcript: "assistant: kaise hain\nuser: theek hoon", ...o })!;
  assert.equal((await processBolnaFollowUpEnd(repos, end({ id: "other" }), clock)).result, "unknown_followup");
  assert.equal((await processBolnaFollowUpEnd(repos, end({ status: "no-answer" }), clock)).result, "status_only");
  assert.equal((await processBolnaFollowUpEnd(repos, end({ answered_by_voice_mail: true, extracted_data: { condition: "better" } }), clock)).result, "status_only");
  assert.equal((await processBolnaFollowUpEnd(repos, end({ extracted_data: { condition: "feeling ok" } }), clock)).result, "no_answer"); // free text is never guessed
  let r = await processBolnaFollowUpEnd(repos, end({ summary: "s", extracted_data: { condition: "better", needs_doctor: "no", took_regularly: "yes" } }), clock);
  assert.equal(r.result, "recorded");
  assert.deepEqual(r.followUp!.answers.voice, { condition: "better", needsDoctor: false, tookRegularly: "yes" });
  assert.equal((await processBolnaFollowUpEnd(repos, end({ extracted_data: { condition: "worse" } }), clock)).result, "duplicate");
  f = (await repos.followUps.get(f.id))!;
  assert.equal(f.answers.voice.condition, "better");
  const shaped = shapeFollowUps([f], new Map([[pid, patient.name]]))[0];
  assert.deepEqual([shaped.needsDoctor, shaped.whatsapp.condition, shaped.voice.condition, shaped.progress.voice], [true, "same", "better", "answered"]);
  assert.ok(!JSON.stringify(shaped).includes("exec-fu-1") && !JSON.stringify(shaped).includes("9000"));

  // ---- once per course, even after more worker runs; an edited (new) revision is a new course; no consent => no send
  assert.equal((await repos.followUps.prepareDue()).prepared, 0);

  const pid2 = newId("p"), rx2 = newId("rx");
  await repos.patients.upsert({ ...patient, id: pid2, phone: "+91 90000 00077", communicationConsent: false });
  assert.ok((await repos.prescriptions.createDraft({ id: rx2, patientId: pid2, source: "typed", parser: "deterministic", transcriptRaw: "x", transcriptEdited: "x", draft: d, unplaced: [], parserNotes: [] })).ok);
  clock = "2026-12-20T00:00:00.000Z";
  assert.ok((await repos.prescriptions.confirm(rx2, { expectedFingerprint: fingerprint(d), idempotencyKey: newId("k").slice(2) })).ok);
  const acc2 = await repos.schedules.accept((await repos.schedules.list(rx2))[0].id, {}); assert.ok(acc2.ok);
  clock = new Date(Date.parse(acc2.events.at(-1)!.scheduledAt) + 60_000).toISOString();
  await repos.dispatch.processDue();
  assert.equal((await repos.followUps.prepareDue()).prepared, 0); // no communication consent

  // consent given, prepared, then withdrawn before the claim => attempts skipped, nothing sent
  await repos.patients.upsert({ ...patient, id: pid2, phone: "+91 90000 00077", communicationConsent: true });
  assert.equal((await repos.followUps.prepareDue()).prepared, 1);
  await repos.patients.upsert({ ...patient, id: pid2, phone: "+91 90000 00077", communicationConsent: false });
  const nothing = await repos.followUps.sendPrepared({ channel: "whatsapp", send: async () => { throw new Error("must not send"); } });
  assert.deepEqual([nothing.sent, nothing.skipped], [0, 3]);

  // a definite not-sent failure retries (bounded); an ambiguous one is never retried
  await repos.patients.upsert({ ...patient, id: pid2, phone: "+91 90000 00077", communicationConsent: true });
  const f2 = (await repos.followUps.list()).find((x) => x.patientId === pid2)!;
  assert.equal(f2.attempts.voice.status, "prepared");
  const sendVoice = (e: Error) => repos.followUps.sendPrepared({ channel: "voice", send: async () => { throw e; } });
  assert.equal((await sendVoice(new ReminderSendError("cfg", "not_configured", true))).retryable, 1);
  assert.equal((await sendVoice(new ReminderSendError("timeout", "send_error", false))).failed, 1);
  assert.equal((await repos.followUps.get(f2.id))!.attempts.voice.outcomeUnknown, true);
  assert.equal((await sendVoice(new Error("again"))).considered, 0);

  console.log("followup-check: all assertions passed");
}
main().catch((e) => { console.error(e); process.exit(1); });
