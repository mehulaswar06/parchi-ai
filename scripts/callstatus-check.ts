import assert from "node:assert/strict";
import { eventTypeFor, isTerminalStatus, playbackEventId, pollDecision, POLL_MIN_INTERVAL_MS, POLL_TIMEOUT_MS, shouldLogPlayback, stageEffect, statusEventId } from "../lib/calls/status";

// Mapping: every status the ticket names, one distinct event type; queued/initiated/unknown are not recorded.
assert.deepEqual(["ringing", "in-progress", "completed", "no-answer", "busy", "failed", "canceled"].map(eventTypeFor),
  ["call_ringing", "call_answered", "call_completed", "call_no_answer", "call_busy", "call_failed", "call_canceled"]);
for (const s of ["queued", "initiated", "weird"]) assert.equal(eventTypeFor(s), null);
for (const s of ["completed", "no-answer", "busy", "failed", "canceled"]) assert.ok(isTerminalStatus(s));
for (const s of ["queued", "ringing", "in-progress", null, undefined]) assert.ok(!isTerminalStatus(s));

// Idempotency: deterministic ids, one per (call, status); playback id distinct from completed.
assert.equal(statusEventId("k", "ringing"), statusEventId("k", "ringing"));
assert.notEqual(statusEventId("k", "ringing"), statusEventId("k", "completed"));
assert.notEqual(playbackEventId("k"), statusEventId("k", "completed"));
assert.notEqual(eventTypeFor("completed"), "prescription_playback_completed");

// Unanswered never reaches confirmed/done.
for (const s of ["no-answer", "busy", "canceled", "failed"]) { const e = stageEffect(s)!; assert.ok(!e.from.includes("confirmed")); assert.ok(e.to === "no_response" || e.to === "failed"); }
assert.deepEqual(stageEffect("completed"), { from: ["confirmed"], to: "done" });
assert.equal(stageEffect("ringing"), null);

// Playback rule.
const played = { type: "confirmed", payload: { played: true } };
assert.equal(shouldLogPlayback([]), false);
assert.equal(shouldLogPlayback([{ type: "started" }, { type: "no_response" }, { type: "call_no_answer" }, { type: "call_completed" }]), false);
assert.equal(shouldLogPlayback([{ type: "confirmed", payload: { played: false } }]), false); // audio unavailable
assert.equal(shouldLogPlayback([played]), true);
assert.equal(shouldLogPlayback([played, { type: "prescription_playback_completed" }]), false); // once only
assert.equal(shouldLogPlayback([{ type: "call_completed" }, played]), true);

// Poll decision: throttle, terminal, timeout.
const now = new Date("2026-01-01T00:10:00Z"), ago = (ms: number) => new Date(now.getTime() - ms);
const base = { callSid: "CA1", lastStatus: "ringing", lastPolledAt: null, createdAt: ago(10_000), timedOut: false, now };
assert.equal(pollDecision(base), "poll");
assert.equal(pollDecision({ ...base, callSid: "" }), "skip_no_sid");
assert.equal(pollDecision({ ...base, lastPolledAt: ago(POLL_MIN_INTERVAL_MS - 1) }), "throttled");
assert.equal(pollDecision({ ...base, lastPolledAt: ago(POLL_MIN_INTERVAL_MS) }), "poll");
for (const s of ["completed", "no-answer", "busy", "failed", "canceled"]) assert.equal(pollDecision({ ...base, lastStatus: s }), "skip_terminal");
assert.equal(pollDecision({ ...base, createdAt: ago(POLL_TIMEOUT_MS + 1) }), "timeout");
assert.equal(pollDecision({ ...base, createdAt: ago(POLL_TIMEOUT_MS + 1), timedOut: true }), "skip_timed_out");
console.log("callstatus-check: ok");
