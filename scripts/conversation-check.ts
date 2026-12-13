import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { shapeCalls } from "../lib/activity";
import { validTwilioSignature } from "../lib/whatsapp/twilio";
import { isPatientId } from "../lib/db/patientCodes";

// Call activity shaping and Twilio signature checks. The ElevenLabs conversational AI tests are commented out
// below, together with the integration itself (disabled 2026-12-13, product decision).
async function main() {
const now = Date.UTC(2026, 11, 13);
const views = shapeCalls([
  { key: "inbound:CA1", prescriptionId: "rx1", stage: "answered", twilioStatus: null, createdAt: new Date(now), started: { kind: "inbound" } },
], [{ callKey: "inbound:CA1", type: "conversation_outcome", createdAt: new Date(now + 30_000), payload: { duration: 30, concernSummary: "Patient asked for a callback", callbackRequested: true } }]);
assert.equal(views[0].direction, "incoming");
assert.equal(views[0].durationSeconds, 30);
assert.equal(views[0].callbackRequested, true);
assert.equal(views[0].concernSummary, "Patient asked for a callback");

// Twilio request signatures: Twilio may sign the URL with or without the default port; both must validate.
{
  const token = "test-only-twilio-token-0123456789";
  const params = new URLSearchParams({ CallSid: "CA1", From: "+15550000000", Digits: "1" });
  const body = [...params.keys()].sort().map((k) => k + params.get(k)).join("");
  const sign = (u: string, t = token) => createHmac("sha1", t).update(u + body).digest("base64");
  const url = "https://example.test/api/calls/twiml?k=abc";
  assert.equal(validTwilioSignature(url, params, sign(url), token), true);
  assert.equal(validTwilioSignature(url, params, sign("https://example.test:443/api/calls/twiml?k=abc"), token), true);
  assert.equal(validTwilioSignature(url, params, sign(url, "another-token-0123456789abcdef"), token), false);
  assert.equal(validTwilioSignature(url, new URLSearchParams({ CallSid: "CA1", From: "+15550000000", Digits: "2" }), sign(url), token), false);
  assert.equal(validTwilioSignature(url, params, null, token), false);
}
// Patient call codes: only plain generated ids reach the database.
for (const ok of ["p_abc123", "p-x9_Y", "rx-livecall-1"]) assert.equal(isPatientId(ok), true, ok);
for (const bad of ["", "a b", "p_1;drop", "x".repeat(81), null, 42]) assert.equal(isPatientId(bad), false, String(bad));
console.log("CONVERSATION CHECKS PASSED (conversational AI disabled; activity + Twilio signature checks)");
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });

// ---- Disabled: original conversational AI checks (restore with the integration) ----
// import assert from "node:assert/strict";
// import { signConversationTool, verifyConversationTool } from "../lib/calls/conversation";
// import { AGENT_FIRST_MESSAGE, PIN_AGENT_PROMPT, agentCallEnabled, startAgentCall } from "../lib/calls/agentCall";
// import { POST as postTool } from "../app/api/calls/conversation/tool/route";
// import { shapeCalls } from "../lib/activity";
// import { POST as postElevenLabsWebhook } from "../app/api/webhooks/elevenlabs/route";
// import { createHmac } from "node:crypto";
// import { validTwilioSignature } from "../lib/whatsapp/twilio";
//
// async function main() {
// process.env.PARCHI_CONVERSATION_TOOL_SECRET = "test-only-secret-at-least-thirty-two-bytes";
// const now = Date.UTC(2026, 11, 13);
// const token = signConversationTool("call-A", now);
// assert.equal(verifyConversationTool(token, "call-A", now), true);
// assert.equal(verifyConversationTool(token, "call-B", now), false);
// assert.equal(verifyConversationTool(token + "x", "call-A", now), false);
// assert.equal(verifyConversationTool(token, "call-A", now + 3601_000), false);
//
// const views = shapeCalls([
//   { key: "inbound:CA1", prescriptionId: "rx1", stage: "answered", twilioStatus: null, createdAt: new Date(now), started: { kind: "inbound" } },
// ], [{ callKey: "inbound:CA1", type: "conversation_outcome", createdAt: new Date(now + 30_000), payload: { duration: 30, concernSummary: "Patient asked for a callback", callbackRequested: true } }]);
// assert.equal(views[0].direction, "incoming");
// assert.equal(views[0].durationSeconds, 30);
// assert.equal(views[0].callbackRequested, true);
// assert.equal(views[0].concernSummary, "Patient asked for a callback");
//
// process.env.ELEVENLABS_WEBHOOK_SECRET = "test-only-webhook-secret";
// const raw = JSON.stringify({ type: "post_call_audio", data: { full_audio: "never-store-this" } });
// const t = Math.floor(Date.now() / 1000);
// const sig = createHmac("sha256", process.env.ELEVENLABS_WEBHOOK_SECRET).update(`${t}.${raw}`).digest("hex");
// const request = (body: string, signature: string) => new Request("https://example.test/api/webhooks/elevenlabs", { method: "POST", headers: { "elevenlabs-signature": signature }, body });
// assert.equal((await postElevenLabsWebhook(request(raw, `t=${t},v0=${sig}`))).status, 204);
// assert.equal((await postElevenLabsWebhook(request(raw + " ", `t=${t},v0=${sig}`))).status, 401);
// assert.equal((await postElevenLabsWebhook(request(raw, `t=${t - 600},v0=${sig}`))).status, 401);
//
// // End-to-end ElevenLabs calls: nothing health-related before the PIN, and the flow is off unless explicitly enabled.
// const health = /(medicine|medication|tablet|capsule|syrup|dose|prescription|doctor|clinic|diagnos|health|illness|disease|patient|दवा|दवाई|गोली|खुराक|डॉक्टर|बीमार|इलाज|पर्ची|मरीज|औषध|गोळी|आजार)/i;
// for (const m of Object.values(AGENT_FIRST_MESSAGE)) assert.ok(!health.test(m), `health term before PIN: ${m.match(health)?.[0]}`);
// assert.ok(PIN_AGENT_PROMPT.includes('"verify_pin"') && PIN_AGENT_PROMPT.includes("verified=true"));
// assert.ok(!PIN_AGENT_PROMPT.includes("{{approved_instructions}}"), "agent gets no instructions before verification");
// delete process.env.PARCHI_ENABLE_AGENT_CALLS;
// assert.equal(agentCallEnabled(), false);
// const disabled = await startAgentCall("rx-any");
// assert.equal(disabled.ok, false);
// assert.equal(!disabled.ok && disabled.status, 503);
// // verify_pin needs the call-scoped bearer token like every other tool action.
// const toolReq = (auth: string, body: unknown) => new Request("https://example.test/api/calls/conversation/tool", { method: "POST", headers: { authorization: auth, "content-type": "application/json" }, body: JSON.stringify(body) });
// assert.equal((await postTool(toolReq("Bearer nope", { callRef: "call-ref-0001", action: "verify_pin", pin: "123456" }))).status, 401);
// assert.equal((await postTool(toolReq(`Bearer ${signConversationTool("call-ref-0001")}`, { callRef: "call-ref-0001", action: "verify_pin", pin: "123456", extra: 1 }))).status, 400);
//
// // Twilio request signatures: Twilio may sign the URL with or without the default port; both must validate.
// {
//   const token = "test-only-twilio-token-0123456789";
//   const params = new URLSearchParams({ CallSid: "CA1", From: "+15550000000", Digits: "1" });
//   const body = [...params.keys()].sort().map((k) => k + params.get(k)).join("");
//   const sign = (u: string, t = token) => createHmac("sha1", t).update(u + body).digest("base64");
//   const url = "https://example.test/api/calls/twiml?k=abc";
//   assert.equal(validTwilioSignature(url, params, sign(url), token), true);
//   assert.equal(validTwilioSignature(url, params, sign("https://example.test:443/api/calls/twiml?k=abc"), token), true);
//   assert.equal(validTwilioSignature(url, params, sign(url, "another-token-0123456789abcdef"), token), false);
//   assert.equal(validTwilioSignature(url, new URLSearchParams({ CallSid: "CA1", From: "+15550000000", Digits: "2" }), sign(url), token), false);
//   assert.equal(validTwilioSignature(url, params, null, token), false);
// }
// console.log("CONVERSATION CHECKS PASSED");
// }
// void main().catch((error) => { console.error(error); process.exitCode = 1; });
