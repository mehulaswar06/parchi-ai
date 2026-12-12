import assert from "node:assert/strict";
import { accessEventLabel, callEventLabel, callStatus, doseStatusLabel, isRemindable, shapeAccess, shapeAssistance, shapeCalls, shapeDoses, summarizeAdherence } from "../lib/activity";

const t = (s: string) => new Date(`2026-12-12T${s}:00Z`);

// call status
assert.deepEqual(callStatus("done", null), { label: "Completed", tone: "green", terminal: true });
assert.equal(callStatus("queued", "ringing").label, "Ringing");
assert.equal(callStatus("queued", "busy").terminal, true);
assert.equal(callStatus("queued", null).label, "Calling");
assert.equal(callStatus("failed", null).tone, "red");
assert.equal(callEventLabel("weird_type")[0], "Weird type");
assert.equal(accessEventLabel("code_locked")[1], "red");

// calls: newest first, timeline oldest first, reminder detected, nothing sensitive leaks
const calls = shapeCalls(
  [{ key: "a", stage: "done", twilioStatus: "completed", createdAt: t("05:00"), started: { kind: "reminder", doseEventId: "rev:m1:0" } }, { key: "b", stage: "no_response", twilioStatus: "no-answer", createdAt: t("06:00"), started: null }],
  [{ callKey: "a", type: "call_answered", createdAt: t("05:02"), payload: { answeredBy: "human" } }, { callKey: "a", type: "started", createdAt: t("05:00") }, { callKey: "b", type: "call_no_answer", createdAt: t("06:01") }],
);
assert.deepEqual(calls.map((c) => c.key), ["b", "a"]);
assert.deepEqual(calls[1].timeline.map((e) => e.type), ["started", "call_answered"]);
assert.equal(calls[1].kind, "reminder"); assert.equal(calls[1].doseEventId, "rev:m1:0"); assert.equal(calls[0].kind, "followup");
assert.ok(!JSON.stringify(calls).includes("human"));

// access: grouped by sid, sid not exposed, numbered oldest=1 and listed newest first, whatsapp detected
const access = shapeAccess([
  { callSid: "CA1", type: "code_ok", createdAt: t("07:01") }, { callSid: "CA1", type: "call_started", createdAt: t("07:00") }, { callSid: "CA1", type: "audio_played", createdAt: t("07:02") },
  { callSid: "wamid.X", type: "wa_sent", createdAt: t("08:00") }, { callSid: "wamid.X", type: "wa_delivered", createdAt: t("08:01") },
]);
assert.equal(access.length, 2);
assert.deepEqual(access.map((s) => [s.n, s.channel]), [[2, "whatsapp"], [1, "call"]]);
assert.equal(access[1].outcome.label, "Instructions played");
assert.ok(!JSON.stringify(access).includes("CA1") && !JSON.stringify(access).includes("wamid"));
assert.deepEqual(shapeAccess([]), []);

// assistance: open first, then newest
const as = shapeAssistance([
  { id: "r1", channel: "call", message: null, status: "resolved", createdAt: t("09:00"), resolvedAt: t("09:30") },
  { id: "o1", channel: "call", message: "x", status: "open", createdAt: t("03:00"), resolvedAt: null },
  { id: "o2", channel: "whatsapp", message: null, status: "open", createdAt: t("04:00"), resolvedAt: null },
]);
assert.deepEqual(as.map((r) => r.id), ["o2", "o1", "r1"]);
assert.equal(as[2].open, false);

// doses + adherence
const mk = (id: string, at: string | null, status: string, current = true) => ({ id, medicineId: "m", scheduledAt: at ? t(at) : null, status, recordedAt: t("00:00"), medicineName: "Paracetamol", dose: "500 mg", current });
const doses = shapeDoses([mk("d3", "20:00", "pending"), mk("d1", "08:00", "reported_taken"), mk("d2", "14:00", "no_response"), mk("d0", "07:00", "superseded", false), mk("d4", "09:00", "help_requested"), mk("d5", "10:00", "reported_not_taken")]);
assert.deepEqual(doses.map((d) => d.id), ["d0", "d1", "d4", "d5", "d2", "d3"]);
assert.deepEqual(doses.filter((d) => d.remindable).map((d) => d.id), ["d2", "d3"]);
assert.equal(isRemindable("pending", false), false);
assert.equal(isRemindable("reported_taken", true), false);
assert.equal(doseStatusLabel("reported_taken")[0], "Taken");
const s = summarizeAdherence(doses, t("15:00"));
assert.deepEqual(s, { total: 5, due: 4, taken: 1, notTaken: 1, helpRequested: 1, noResponse: 1, pending: 0, takenPercent: 25 });
assert.equal(summarizeAdherence([], t("15:00")).takenPercent, null);
assert.equal(summarizeAdherence(doses, t("01:00")).due, 0); // nothing due yet (superseded ignored)

console.log("activity-check: ok");
