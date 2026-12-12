import assert from "node:assert/strict";
import { signConversationTool, verifyConversationTool } from "../lib/calls/conversation";
import { shapeCalls } from "../lib/activity";
import { POST as postElevenLabsWebhook } from "../app/api/webhooks/elevenlabs/route";
import { createHmac } from "node:crypto";

async function main() {
process.env.PARCHI_CONVERSATION_TOOL_SECRET = "test-only-secret-at-least-thirty-two-bytes";
const now = Date.UTC(2026, 11, 13);
const token = signConversationTool("call-A", now);
assert.equal(verifyConversationTool(token, "call-A", now), true);
assert.equal(verifyConversationTool(token, "call-B", now), false);
assert.equal(verifyConversationTool(token + "x", "call-A", now), false);
assert.equal(verifyConversationTool(token, "call-A", now + 3601_000), false);

const views = shapeCalls([
  { key: "inbound:CA1", prescriptionId: "rx1", stage: "answered", twilioStatus: null, createdAt: new Date(now), started: { kind: "inbound" } },
], [{ callKey: "inbound:CA1", type: "conversation_outcome", createdAt: new Date(now + 30_000), payload: { duration: 30, concernSummary: "Patient asked for a callback", callbackRequested: true } }]);
assert.equal(views[0].direction, "incoming");
assert.equal(views[0].durationSeconds, 30);
assert.equal(views[0].callbackRequested, true);
assert.equal(views[0].concernSummary, "Patient asked for a callback");

process.env.ELEVENLABS_WEBHOOK_SECRET = "test-only-webhook-secret";
const raw = JSON.stringify({ type: "post_call_audio", data: { full_audio: "never-store-this" } });
const t = Math.floor(Date.now() / 1000);
const sig = createHmac("sha256", process.env.ELEVENLABS_WEBHOOK_SECRET).update(`${t}.${raw}`).digest("hex");
const request = (body: string, signature: string) => new Request("https://example.test/api/webhooks/elevenlabs", { method: "POST", headers: { "elevenlabs-signature": signature }, body });
assert.equal((await postElevenLabsWebhook(request(raw, `t=${t},v0=${sig}`))).status, 204);
assert.equal((await postElevenLabsWebhook(request(raw + " ", `t=${t},v0=${sig}`))).status, 401);
assert.equal((await postElevenLabsWebhook(request(raw, `t=${t - 600},v0=${sig}`))).status, 401);
console.log("CONVERSATION CHECKS PASSED");
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });
