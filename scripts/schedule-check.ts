/**
 * Round 3 · Step 3 — medication scheduling engine, persistence, idempotency, revisions and due-event processing.
 *   npm run test:schedule                                   engine + in-memory repository (offline)
 *   PARCHI_TEST_POSTGRES=1 POSTGRES_DB_URL=... also against real Postgres (throwaway test-* namespace)
 */
import assert from "node:assert/strict";
import { parseTranscript } from "../lib/parser";
import { buildRevision, newId, type PrescriptionRevision } from "../lib/data/models";
import { confirmCandidate, viewMatch } from "../lib/medicines/draftMatch";
import { calculateQuantity } from "../lib/medicines/quantity";
import { applyAcceptance, generateEvents, proposeSchedule, reconcileEvents, utcToZoned, zonedToUtc, type MedicationSchedule } from "../lib/schedule/engine";
import { applyProviderStatus, buildAttempt, ReminderSendError, type OutboundReminder, type ReminderSender } from "../lib/schedule/dispatch";
import { MemoryBackend } from "../lib/data/backends/memory";
import { ParchiRepositories, type StorageBackend } from "../lib/data/repository";
import { fingerprint, validateDraft, blockers } from "../lib/validate";
import type { DraftState } from "../lib/types";

let n = 0;
const ok = (l: string) => { n++; console.log(`  ok ${String(n).padStart(2)}  ${l}`); };
const T0 = "2026-12-12T18:30:00.000Z"; // 00:00 IST, 13 Dec 2026

/** Parse a dictation and resolve identity the way the doctor would (confirm each exact match). */
function draftOf(text: string): DraftState {
  const d = parseTranscript(text).draft;
  d.medicines = d.medicines.map((m) => (viewMatch(m).effective ? confirmCandidate(m, viewMatch(m).effective!.key) : { ...m, nameVerified: true }));
  return d;
}
function revOf(text: string): PrescriptionRevision {
  return buildRevision({ id: "rx-eng", patientId: "p-eng", draft: draftOf(text) }, { revision: 1, fingerprint: "00000000", confirmedAt: T0, doctorName: "d", doctorLabel: "l", idempotencyKey: null });
}
function plan(text: string, i = 0, input = {}) {
  const rev = revOf(text);
  const s = proposeSchedule(rev, rev.medicines[i], T0);
  const a = applyAcceptance(s, input, T0);
  return { s, a, events: a.ok ? generateEvents(a.schedule, T0) : [] };
}
const unitsOf = (ev: { unitsPerAdministration: string }[]) => ev.reduce((t, e) => t + Number(e.unitsPerAdministration.replace("½", ".5")), 0);
const times = (ev: { localTime: string }[]) => [...new Set(ev.map((e) => e.localTime))];

// ================================================================ ENGINE
{ const r = plan("Paracetamol 650 mg ek goli subah, paanch din."); assert.equal(r.s.status, "pending_acceptance"); assert.equal(r.events.length, 5); assert.deepEqual(times(r.events), ["08:00"]); ok("once daily (“subah”) for 5 days → 5 events at 8:00 AM"); }
{ const r = plan("Paracetamol 650 mg ek tablet din mein do baar, do din."); assert.equal(r.events.length, 4); assert.deepEqual(times(r.events), ["08:00", "20:00"]); assert.equal(unitsOf(r.events), 4); ok("twice daily for 2 days → 4 events (8:00 AM, 8:00 PM), 4 tablets — not every-12-hours"); }
{ const r = plan("Paracetamol 650 mg ek goli din mein teen baar, teen din."); assert.equal(r.events.length, 9); assert.deepEqual(times(r.events), ["08:00", "14:00", "20:00"]); ok("three times daily for 3 days → 9 events (8 AM, 2 PM, 8 PM)"); }
{ const r = plan("Paracetamol 650 mg ek goli subah shaam, paanch din."); assert.equal(r.events.length, 10); assert.deepEqual(times(r.events), ["08:00", "19:00"]); ok("morning & evening for 5 days → 10 events (8:00 AM, 7:00 PM)"); }
{
  const r = plan("Paracetamol 500 mg 1-0-2 goli, teen din.");
  assert.equal(r.events.length, 6); assert.equal(unitsOf(r.events), 9);
  assert.deepEqual(r.events.slice(0, 2).map((e) => [e.localTime, e.unitsPerAdministration]), [["08:00", "1"], ["19:00", "2"]]);
  assert.ok(!r.events.some((e) => e.localTime === "14:00"), "zero-dose afternoon slot produces no event");
  ok("1-0-2 for 3 days → 6 events, 9 tablets (1 at 8 AM, 2 at 7 PM); zero slot skipped");
}
{
  const rev = revOf("Paracetamol 650 mg ek goli din mein do baar, paanch din. Cetirizine 10 mg ek goli raat ko, teen din.");
  const [a, b] = rev.medicines.map((m) => proposeSchedule(rev, m, T0));
  const ea = generateEvents((applyAcceptance(a, {}, T0) as { schedule: MedicationSchedule }).schedule, T0), eb = generateEvents((applyAcceptance(b, {}, T0) as { schedule: MedicationSchedule }).schedule, T0);
  assert.equal(ea.length, 10); assert.equal(eb.length, 3); assert.deepEqual(times(eb), ["21:00"]); assert.notEqual(a.id, b.id);
  ok("two medicines schedule independently (10 + 3 events, separate schedule ids)");
}
{ const r = plan("Metformin 500 mg 1-0-1 goli, paanch din."); assert.equal(r.events.length, 10); assert.ok(r.events.every((e) => e.localTime !== "14:00")); ok("zero-dose slots never create events (1-0-1)"); }
{
  for (const t of ["Paracetamol 650 mg ek goli din mein ek baar, paanch din.", "Paracetamol 650 mg ek goli subah shaam, paanch din.", "Paracetamol 650 mg ek goli din mein teen baar, teen din.", "Cetirizine 10 mg ek goli raat ko, teen din."]) {
    const r = plan(t); assert.ok(r.a.ok && r.s.needsInput === null, t);
  }
  const qid = plan("Paracetamol 500 mg ek goli din mein chaar baar, do din.");
  assert.equal(qid.s.needsInput, "times"); assert.ok(!qid.a.ok, "QID has no default times — must be entered");
  ok("no time entry needed for standard daily schedules (OD, BD, TDS, HS); QID asks for times");
}
{
  const rev = revOf("Paracetamol 650 mg ek goli din mein do baar, chaar din.");
  const s0 = proposeSchedule(rev, rev.medicines[0], T0);
  const a1 = applyAcceptance(s0, {}, T0); assert.ok(a1.ok);
  const ev1 = reconcileEvents(a1.schedule, [], T0);
  assert.equal(ev1.length, 8);
  // two days later the doctor moves the evening reminder to 9 PM
  const later = "2026-12-14T12:00:00.000Z"; // 17:30 IST, 14 Dec
  const a2 = applyAcceptance(a1.schedule, { times: { bd2: "21:00" } }, later); assert.ok(a2.ok);
  assert.equal(a2.schedule.version, a1.schedule.version + 1); assert.equal(a2.schedule.timingSource, "doctor_adjusted");
  const w = reconcileEvents(a2.schedule, ev1, later);
  const cancelled = w.filter((e) => e.status === "cancelled"), created = w.filter((e) => e.status === "scheduled");
  assert.ok(cancelled.every((e) => e.localTime === "20:00" && Date.parse(e.scheduledAt) > Date.parse(later)) && cancelled.length === 3);
  assert.ok(created.every((e) => e.localTime === "21:00" && Date.parse(e.scheduledAt) > Date.parse(later)) && created.length === 3);
  assert.ok(!w.some((e) => Date.parse(e.scheduledAt) <= Date.parse(later)), "past events untouched");
  ok("editing a reminder time regenerates only future events (3 cancelled 8 PM → 3 new 9 PM; history kept)");
}
{
  const r = plan("Paracetamol 650 mg ek goli har 8 ghante, teen din.");
  assert.equal(r.s.kind, "interval"); assert.equal(r.s.needsInput, "anchor"); assert.ok(!r.a.ok, "first-dose anchor required");
  const a = applyAcceptance(r.s, { firstDoseTime: "06:00" }, T0); assert.ok(a.ok);
  const ev = generateEvents(a.schedule, T0);
  assert.equal(ev.length, 9);
  for (let i = 1; i < ev.length; i++) assert.equal(Date.parse(ev[i].scheduledAt) - Date.parse(ev[i - 1].scheduledAt), 8 * 3600_000);
  assert.deepEqual(times(ev), ["06:00", "14:00", "22:00"]);
  ok("explicit every-8-hours preserved exactly (anchor 6 AM → 6, 2 PM, 10 PM; 9 events)");
}
{ const r = plan("Paracetamol 650 mg ek goli din mein do baar."); assert.equal(r.s.status, "not_schedulable"); assert.match(r.s.reason!, /Duration missing/); ok("missing duration prevents scheduling"); }
{
  const rev = buildRevision({ id: "rx-eng", patientId: "p-eng", draft: { ...draftOf("Paracetamol 650 mg din mein do baar, paanch din."), medicines: draftOf("Paracetamol 650 mg din mein do baar, paanch din.").medicines.map((m) => ({ ...m, dose: null })) } }, { revision: 1, fingerprint: "x", confirmedAt: T0, doctorName: "d", doctorLabel: "l", idempotencyKey: null });
  const s = proposeSchedule(rev, rev.medicines[0], T0); assert.equal(s.status, "not_schedulable"); assert.match(s.reason!, /Units per dose missing/);
  ok("missing dose prevents scheduling");
}
{ const r = plan("Paracetamol 650 mg ek goli zarurat ho to, teen din."); assert.equal(r.s.status, "not_schedulable"); assert.match(r.s.reason!, /As-needed/); assert.equal(r.events.length, 0); ok("PRN is not automatically scheduled"); }
{
  const rev = revOf("Paracetamol 650 mg ek goli din mein do baar, paanch din.");
  const s = proposeSchedule(rev, { ...rev.medicines[0], frequency: "Taper: 2 tablets then 1 tablet" }, T0);
  assert.equal(s.status, "not_schedulable"); assert.match(s.reason!, /Tapering/);
  ok("tapering is not automatically scheduled");
}
{
  assert.equal(zonedToUtc("2026-12-13", "08:00", "Asia/Kolkata"), "2026-12-13T02:30:00.000Z");
  assert.deepEqual(utcToZoned("2026-12-13T14:30:00.000Z", "Asia/Kolkata"), { date: "2026-12-13", time: "20:00" });
  const r = plan("Paracetamol 650 mg ek tablet din mein do baar, do din.");
  assert.equal(r.events[0].scheduledAt, "2026-12-13T02:30:00.000Z"); assert.equal(r.events[0].localTime, "08:00"); assert.equal(r.events[0].timeZone, "Asia/Kolkata");
  assert.equal(r.s.startDate, "2026-12-13"); assert.equal((r.a as { schedule: MedicationSchedule }).schedule.endDate, "2026-12-14");
  ok("Asia/Kolkata: 8:00 AM IST stored as 02:30Z; start/end dates local");
}
{
  const r = plan("Paracetamol 500 mg 1-0-2 goli, teen din.");
  assert.equal(r.s.totalUnits, "9"); assert.equal(r.s.approvedTotal, "9"); assert.equal(r.s.reconciliation, "matches");
  const half = plan("Amlodipine 5 mg aadhi goli din mein do baar, chaar din.");
  assert.equal(half.s.totalUnits, "4"); assert.equal(half.s.reconciliation, "matches"); assert.ok(half.events.every((e) => e.unitsPerAdministration === "½"));
  const syrup = plan("Paracetamol syrup 5 ml din mein teen baar, teen din.");
  assert.equal(syrup.events.length, 9); assert.equal(syrup.s.reconciliation, "not_applicable"); assert.ok(syrup.events.every((e) => e.unitType === "ml"));
  ok("quantity reconciliation: schedule units = approved course total (9, ½×2×4=4); liquids scheduled without tablet totals");
}
{
  const d = parseTranscript("Paracetamol 650 mg ek goli din mein do baar, paanch din.").draft;
  assert.equal(viewMatch(d.medicines[0]).effective?.medicineId, "paracetamol");
  assert.equal(calculateQuantity(d.medicines[0]).status === "calculated" && calculateQuantity(d.medicines[0]).totalLabel, "10 tablets");
  ok("existing matching and quantity calculation unchanged");
}

// ================================================================ REPOSITORY CONTRACT
async function contract(label: string, mk: () => StorageBackend) {
  let clock = T0;
  const backend = mk();
  const repos = new ParchiRepositories(backend, () => clock);
  await repos.seedIfEmpty();
  // seeded confirmed prescription already carries pending proposals (no events)
  const seed = await repos.snapshot();
  assert.ok(seed.schedules.some((s) => s.prescriptionId === "rx-seed-1" && s.status === "pending_acceptance"));
  assert.equal(seed.doseEvents.length, 0);

  const pid = newId("p");
  await repos.patients.upsert({ id: pid, name: "Rekha Sen (Synthetic)", age: 40, sex: "F", language: "mr", phone: "", consent: true, communicationConsent: false });
  const rxId = newId("rx");
  const draft = draftOf("Paracetamol 650 mg ek tablet din mein do baar, do din tak. Cetirizine 10 mg ek goli raat ko, teen din. Ibuprofen 400 mg ek goli zarurat ho to, teen din.");
  draft.medicines = draft.medicines.map((m) => ({ ...m, timing: m.timing ?? "After food" }));
  const created = await repos.prescriptions.createDraft({ id: rxId, patientId: pid, source: "typed", parser: "deterministic", transcriptRaw: "x", transcriptEdited: "x", draft, unplaced: [], parserNotes: [] });
  assert.ok(created.ok);
  const issues = blockers(validateDraft({ draft, unplaced: [], acknowledged: [], parser: "deterministic" }));
  assert.deepEqual(issues, [], JSON.stringify(issues));
  const conf = await repos.prescriptions.confirm(rxId, { expectedFingerprint: fingerprint(draft), idempotencyKey: newId("k").slice(2) });
  assert.ok(conf.ok);

  // proposals created on confirmation: pending, no events (acceptance required — 22)
  let scheds = await repos.schedules.list(rxId);
  assert.equal(scheds.length, 3);
  const [pcm, cet, ibu] = draft.medicines.map((m) => scheds.find((s) => s.medicineId === m.id)!);
  assert.equal(pcm.status, "pending_acceptance"); assert.equal(ibu.status, "not_schedulable");
  assert.equal((await repos.schedules.events(rxId)).length, 0, "no events before acceptance");
  const propAgain = await repos.schedules.propose(rxId); assert.ok(propAgain.ok && propAgain.schedules.length === 3, "propose is idempotent");

  // 15 / 16: duplicate and concurrent acceptance
  const a1 = await repos.schedules.accept(pcm.id, {}); assert.ok(a1.ok && a1.events.length === 4);
  const a2 = await repos.schedules.accept(pcm.id, {}); assert.ok(a2.ok && a2.schedule.version === a1.schedule.version);
  const conc = await Promise.all([repos.schedules.accept(cet.id, {}), repos.schedules.accept(cet.id, {}), repos.schedules.accept(cet.id, {})]);
  assert.ok(conc.every((r) => r.ok));
  let events = await repos.schedules.events(rxId);
  assert.equal(events.length, 4 + 3, "no duplicate events from repeated or concurrent requests");
  assert.equal(new Set(events.map((e) => e.id)).size, events.length);
  assert.ok(!(await repos.schedules.accept(ibu.id, {})).ok, "PRN cannot be accepted");

  // 18/19: a fresh repository instance (restart / another session) sees the same active schedule & events
  const other = new ParchiRepositories(label === "memory" ? backend : mk(), () => clock);
  const otherScheds = await other.schedules.list(rxId);
  assert.equal(otherScheds.find((s) => s.id === pcm.id)?.status, "active");
  assert.equal((await other.schedules.events(rxId)).length, 7);

  // 21: consent checked before dispatch; 24: nothing becomes TAKEN or delivered
  clock = "2026-12-13T02:35:00.000Z"; // 08:05 IST — the 8:00 AM dose is due
  let run = await repos.dispatch.processDue({ channel: "unassigned" });
  assert.equal(run.prepared.length, 0); assert.equal(run.skipped.no_communication_consent, 1);
  await repos.patients.upsert({ id: pid, name: "Rekha Sen (Synthetic)", age: 40, sex: "F", language: "mr", phone: "+91 90000 00099", consent: true, communicationConsent: true });
  const [r1, r2] = await Promise.all([repos.dispatch.processDue({ channel: "whatsapp" }), repos.dispatch.processDue({ channel: "whatsapp" })]);
  assert.equal(r1.prepared.length + r2.prepared.length, 1, "concurrent processors prepare a reminder once");
  const payload = (r1.prepared[0] ?? r2.prepared[0])!;
  assert.deepEqual(Object.keys(payload).sort(), ["approvedInstructionReference", "communicationChannel", "doseEventId", "medicineId", "patientId", "preferredLanguage", "prescriptionId", "prescriptionRevision", "scheduledAt"].sort());
  assert.equal(payload.preferredLanguage, "mr");
  run = await repos.dispatch.processDue();
  assert.equal(run.prepared.length, 0); assert.equal(run.skipped.already_prepared, 1);
  const attempts = (await repos.dispatch.attempts()).filter((a) => a.prescriptionId === rxId);
  assert.ok(attempts.length === 1 && attempts[0].status === "prepared" && attempts[0].providerConfirmed === false);
  events = await repos.schedules.events(rxId);
  assert.ok(events.every((e) => ["scheduled", "cancelled", "superseded"].includes(e.status)), "no TAKEN / delivered status on schedule events");

  // WhatsApp sending with a FAKE sender (no network): claim-before-send, once each, status recording, never TAKEN
  const calls: OutboundReminder[] = [];
  let mode: "ok" | "unknown_fail" | "not_sent_once" = "ok", failed1 = false;
  const fake: ReminderSender = {
    channel: "whatsapp",
    async send(m) {
      calls.push(m);
      await new Promise((r) => setTimeout(r, 5)); // widen the race window for the concurrent run
      if (mode === "unknown_fail") throw new ReminderSendError("timeout", "timeout");
      if (mode === "not_sent_once" && !failed1) { failed1 = true; throw new ReminderSendError("not configured", "not_configured", true); }
      return { providerMessageId: `wamid.FAKE.${calls.length}` };
    },
  };
  const [s1, s2] = await Promise.all([repos.dispatch.sendPrepared(fake), repos.dispatch.sendPrepared(fake)]);
  assert.equal(calls.length, 1, "two concurrent workers send the reminder exactly once");
  assert.equal(s1.sent + s2.sent, 1); assert.equal(s1.notClaimed + s2.notClaimed + s1.considered + s2.considered >= 2, true);
  assert.equal(calls[0].to, "+91 90000 00099"); assert.equal(calls[0].medicineName.length > 0, true); assert.equal(calls[0].localTime, "08:00");
  const sentAtt = (await repos.dispatch.attempts()).find((a) => a.prescriptionId === rxId)!;
  assert.ok(sentAtt.status === "sent" && sentAtt.providerConfirmed && sentAtt.providerMessageId === "wamid.FAKE.1" && sentAtt.sentAt && sentAtt.sendCount === 1);
  assert.equal((await repos.dispatch.sendPrepared(fake)).considered, 0); assert.equal(calls.length, 1, "worker retry does not resend");
  assert.equal((await repos.dispatch.processDue({ channel: "whatsapp" })).prepared.length, 0);
  assert.equal((await repos.dispatch.sendPrepared(fake)).sent, 0); assert.equal(calls.length, 1, "re-preparing then re-sending still sends nothing");
  // provider callbacks: monotonic, idempotent, out-of-order safe
  clock = "2026-12-13T02:36:00.000Z";
  await repos.dispatch.recordProviderStatus("wamid.FAKE.1", "read", clock);
  await repos.dispatch.recordProviderStatus("wamid.FAKE.1", "delivered", clock); // late/out-of-order
  await repos.dispatch.recordProviderStatus("wamid.FAKE.1", "failed", clock); // cannot undo read
  await repos.dispatch.recordProviderStatus("wamid.FAKE.1", "read", clock);
  let cur = (await repos.dispatch.attempts()).find((a) => a.id === sentAtt.id)!;
  assert.ok(cur.status === "read" && cur.readAt && cur.deliveredAt && !cur.failedAt);
  assert.equal(await repos.dispatch.recordProviderStatus("wamid.UNKNOWN", "delivered", clock), null);
  assert.equal((await repos.responses.listForPatient(pid)).length, 0, "sending/delivery/read never record a dose as taken");
  assert.ok((await repos.schedules.events(rxId)).every((e) => e.status !== ("taken" as string)));
  {
    const base = { ...sentAtt, status: "sent" as const };
    assert.equal(applyProviderStatus({ ...base }, "failed", clock, [131026]).status, "failed");
    assert.equal(applyProviderStatus({ ...base, status: "failed" as const }, "delivered", clock).status, "delivered", "late delivered heals a failed callback");
    assert.equal(applyProviderStatus({ ...base, status: "failed" as const, providerMessageId: null }, "delivered", clock).status, "failed", "never-sent attempt ignores callbacks");
  }
  // ambiguous failure (timeout after claim) is NOT resent; definite not-sent failure is retried (bounded)
  clock = "2026-12-13T14:35:00.000Z"; // 20:05 IST: the 8 PM paracetamol dose
  await repos.dispatch.processDue({ channel: "whatsapp" });
  mode = "unknown_fail";
  const f1 = await repos.dispatch.sendPrepared(fake); assert.equal(f1.failed, 1);
  const failAtt = (await repos.dispatch.attempts()).filter((a) => a.prescriptionId === rxId && a.status === "failed");
  assert.ok(failAtt.length === 1 && failAtt[0].outcomeUnknown === true && failAtt[0].errorCodes?.[0] === "timeout");
  mode = "ok"; const before = calls.length;
  assert.equal((await repos.dispatch.sendPrepared(fake)).considered, 0); assert.equal(calls.length, before, "failed/unknown outcome is never auto-resent");
  clock = "2026-12-13T15:35:00.000Z"; // 21:05 IST: the 9 PM cetirizine dose
  await repos.dispatch.processDue({ channel: "whatsapp" });
  mode = "not_sent_once";
  const f2 = await repos.dispatch.sendPrepared(fake); assert.equal(f2.retryable, 1);
  const f3 = await repos.dispatch.sendPrepared(fake); assert.equal(f3.sent, 1);
  const cetAtt = (await repos.dispatch.attempts()).find((a) => a.doseEventId.length && a.status === "sent" && a.id !== sentAtt.id)!;
  assert.equal(cetAtt.sendCount, 2); assert.equal(calls.length, before + 2);
  // a late (expired) prepared attempt is skipped, not sent
  {
    const ev = (await repos.schedules.events(rxId)).find((e) => e.id !== sentAtt.doseEventId && e.status === "scheduled" && e.scheduledAt > clock)!;
    await backend.transaction(async (tx) => { const pt = (await tx.getPatient(pid))!; tx.putDispatchAttempt(buildAttempt(ev, pt, "whatsapp", clock)); });
    const sk = await repos.dispatch.sendPrepared(fake); assert.equal(sk.skipped, 1); assert.equal(calls.length, before + 2, "outside the dispatch window nothing is sent");
  }
  assert.equal((await repos.responses.listForPatient(pid)).length, 0);
  console.log("  WhatsApp reminder sending (fake sender) ok");

  // 20: edit after confirmation → schedules superseded, FUTURE events superseded, past kept, old revision cannot dispatch
  clock = "2026-12-13T09:00:00.000Z"; // 14:30 IST day 1: 8 AM pcm event is past
  const rx = (await repos.prescriptions.get(rxId))!;
  const edited = structuredClone(rx.draft); edited.medicines[0].duration_days = 3;
  const patched = await repos.prescriptions.patchDraft(rxId, { draft: edited });
  assert.ok(patched.ok);
  scheds = await repos.schedules.list(rxId);
  assert.ok(scheds.filter((s) => s.prescriptionRevision === 1 && s.status !== "not_schedulable").every((s) => s.status === "superseded"));
  events = await repos.schedules.events(rxId);
  const past = events.filter((e) => Date.parse(e.scheduledAt) <= Date.parse(clock)), future = events.filter((e) => Date.parse(e.scheduledAt) > Date.parse(clock));
  assert.ok(past.length >= 1 && past.every((e) => e.status === "scheduled"), "historical events preserved");
  assert.ok(future.every((e) => e.status === "superseded"), "future events of the old revision invalidated");
  clock = "2026-12-13T14:35:00.000Z"; // 20:05 IST — an old-revision 8 PM event would now be due
  run = await repos.dispatch.processDue();
  assert.equal(run.prepared.length, 0, "superseded revision cannot trigger reminders");
  assert.ok(!(await repos.schedules.accept(pcm.id, {})).ok, "superseded schedule cannot be re-accepted");

  // reconfirm → revision 2 proposals only from the new revision; accept creates new events
  const conf2 = await repos.prescriptions.confirm(rxId, { expectedFingerprint: fingerprint(edited), idempotencyKey: newId("k").slice(2) });
  assert.ok(conf2.ok && conf2.revision.revision === 2);
  scheds = await repos.schedules.list(rxId);
  const r2pcm = scheds.find((s) => s.prescriptionRevision === 2 && s.medicineId === pcm.medicineId)!;
  assert.equal(r2pcm.status, "pending_acceptance"); assert.equal(r2pcm.durationDays, 3);
  const acc2 = await repos.schedules.accept(r2pcm.id, {}); assert.ok(acc2.ok && acc2.events.length === 6);
  assert.ok(acc2.events.every((e) => e.prescriptionRevision === 2));

  // skip
  const r2cet = scheds.find((s) => s.prescriptionRevision === 2 && s.medicineId === cet.medicineId)!;
  const sk = await repos.schedules.skip(r2cet.id); assert.ok(sk.ok && sk.schedule.status === "cancelled" && sk.schedule.cancelledReason === "skipped_by_doctor");

  // completion after the course ends
  clock = "2026-12-20T00:00:00.000Z";
  run = await repos.dispatch.processDue();
  assert.ok(run.completedSchedules >= 1);
  assert.equal((await repos.schedules.list(rxId)).find((s) => s.id === r2pcm.id)?.status, "completed");

  console.log(`SCHEDULE REPOSITORY CONTRACT PASSED (${label})`);
  return backend;
}

async function main() {
  await contract("memory", () => new MemoryBackend());
  ok("repository: proposals on confirm, acceptance required, idempotent + concurrent accept, restart/second session, consent, no duplicate dispatch, revision supersession, completion (memory)");
  if (process.env.PARCHI_TEST_POSTGRES === "1") {
    assert.ok(process.env.POSTGRES_DB_URL);
    const { PostgresBackend, parchiPool } = await import("../lib/data/backends/postgres");
    const env = `test-sched-${Date.now().toString(36)}`;
    const mk = () => new PostgresBackend(parchiPool(), env);
    const b = await contract(`postgres:${env}`, mk);
    await b.clear();
    console.log(`POSTGRES TEST NAMESPACE ${env} DELETED`);
    await parchiPool().end();
    ok("same contract against real Postgres with two independent backends");
  }
  console.log(`SCHEDULING CHECKS PASSED (${n})`);
}
main().catch((e) => { console.error(e); process.exit(1); });
