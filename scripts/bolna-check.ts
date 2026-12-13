import assert from "node:assert/strict";
import { bolnaEndEventId, bolnaStageEffect, bolnaWebhookAuthorized, mapBolnaStatus, normalizeAnswers, parseBolnaPayload } from "../lib/calls/bolnaPayload";
import { shapeCalls } from "../lib/activity";

// Status mapping (Bolna doc enum).
const m = (s: string) => mapBolnaStatus(s);
assert.deepEqual(["ringing", "in-progress", "call-disconnected", "completed", "busy", "no-answer", "canceled"].map(m), ["ringing", "in-progress", "in-progress", "completed", "busy", "no-answer", "canceled"]);
for (const s of ["failed", "error", "stopped", "balance-low"]) assert.equal(m(s), "failed");
for (const s of ["queued", "scheduled", "initiated", "rescheduled", "wat"]) assert.equal(m(s), "queued");

// Stage: answered + completed => done (never no_response); others map correctly.
assert.deepEqual(bolnaStageEffect("completed"), { from: ["queued", "answered", "confirmed"], to: "done" });
assert.equal(bolnaStageEffect("completed", true)!.to, "no_response"); // voicemail is not a patient answer
assert.equal(bolnaStageEffect("in-progress")!.to, "answered");
for (const s of ["busy", "no-answer", "canceled"]) assert.equal(bolnaStageEffect(s)!.to, "no_response");
assert.equal(bolnaStageEffect("failed")!.to, "failed");
assert.equal(bolnaStageEffect("ringing"), null);

// Payload parsing uses `id`, nested telephony_data.recording_url, extracted_data.
const payload = { id: "exec-1", status: "completed", transcript: "assistant: namaste\nuser: haan", summary: "Took meds", extracted_data: { dose_taken: "yes", side_effects: { any: false } },
  conversation_duration: 42.5, termination_reason: "caller_hangup", answered_by_voice_mail: false, telephony_data: { recording_url: "https://x/y.mp3", to_number: "+911234567890" } };
const p = parseBolnaPayload(payload)!;
assert.equal(p.executionId, "exec-1"); assert.equal(p.status, "completed"); assert.equal(p.recordingUrl, "https://x/y.mp3");
assert.deepEqual(p.answers, { dose_taken: "yes", side_effects: '{"any":false}' }); assert.equal(p.durationSec, 42.5);
assert.equal(parseBolnaPayload({ execution_id: "x", status: "completed" }), null); // wrong id field
assert.equal(parseBolnaPayload({ id: "x" }), null); assert.equal(parseBolnaPayload(null), null); assert.equal(parseBolnaPayload("s"), null);
assert.deepEqual(normalizeAnswers(null), {}); assert.deepEqual(normalizeAnswers([1]), {});

// Idempotency key is deterministic per call.
assert.equal(bolnaEndEventId("k"), bolnaEndEventId("k")); assert.notEqual(bolnaEndEventId("k"), bolnaEndEventId("j"));

// Auth.
const secret = "s".repeat(32);
assert.equal(bolnaWebhookAuthorized(secret, `Bearer ${secret}`, null), true);
assert.equal(bolnaWebhookAuthorized(secret, null, secret), true);
assert.equal(bolnaWebhookAuthorized(secret, null, null), false);
assert.equal(bolnaWebhookAuthorized(secret, "Bearer wrong", null), false);
assert.equal(bolnaWebhookAuthorized("short", "Bearer short", null), false); // unconfigured/weak secret never authorizes
assert.equal(bolnaWebhookAuthorized("", "", ""), false);

// Activity feed surfaces transcript + answers, never the recording URL.
const at = new Date("2026-01-01T00:00:00Z");
const [v] = shapeCalls([{ key: "k", stage: "done", twilioStatus: "completed", createdAt: at, started: null }],
  [{ callKey: "k", type: "bolna_call_end", createdAt: at, payload: { transcript: p.transcript, summary: p.summary, answers: p.answers, recordingUrl: p.recordingUrl, durationSec: 42.5 } }]);
assert.equal(v.status.label, "Completed");
assert.equal(v.outcome!.transcript, p.transcript); assert.equal(v.outcome!.hasRecording, true);
assert.deepEqual(v.outcome!.answers[0], { question: "Dose taken", answer: "yes" });
assert.ok(!JSON.stringify(v).includes("https://x/y.mp3"));
assert.equal(shapeCalls([{ key: "k", stage: "done", twilioStatus: null, createdAt: at, started: null }], [])[0].outcome, null);
console.log("bolna-check: all assertions passed");
