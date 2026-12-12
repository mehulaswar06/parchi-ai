import assert from "node:assert/strict";
import { buildMessageText, classifyReply, eventTypeForStatus, normalizePhone, phoneTail, summarizeDelivery } from "../lib/whatsapp/format";

assert.equal(normalizePhone("+91 98765-43210"), "919876543210");
assert.equal(normalizePhone("9876543210"), "919876543210");
assert.equal(phoneTail("+91 98765 43210"), "9876543210");

const text = buildMessageText([{ kind: "intro", text: "नमस्ते अनु जी।" }, { kind: "medicine", text: "1. Paracetamol 500 mg, 1 गोली." }], "hi");
assert.ok(text.includes("Paracetamol") && text.includes("STOP") && text.includes("SAMPLE"));
assert.ok(!/diagnos/i.test(text));

for (const [t, k] of [["1", "taken"], [" Taken. ", "taken"], ["घेतली", "taken"], ["2", "help"], ["HELP", "help"], ["मदद", "help"], ["stop", "stop"], ["STOP ", "stop"], ["hello", "unknown"], ["12", "unknown"], ["", "unknown"]] as const)
  assert.equal(classifyReply({ text: t }).kind, k, t);
assert.deepEqual(classifyReply({ payload: "listen:abc-123_X", text: "Listen" }), { kind: "listen", revisionId: "abc-123_X" });
assert.equal(classifyReply({ payload: "listen:bad id!" }).kind, "unknown");
assert.equal(classifyReply({ payload: "listen:" }).kind, "unknown");

assert.equal(eventTypeForStatus("delivered"), "wa_delivered");
assert.equal(eventTypeForStatus("undelivered"), "wa_failed");
assert.equal(eventTypeForStatus("QUEUED"), null);
assert.equal(eventTypeForStatus("sending"), null);

assert.equal(summarizeDelivery([]), null);
assert.equal(summarizeDelivery([{ sid: "a", type: "wa_voice_sent" }]), null);
const ev = (...r: [string, string][]) => r.map(([sid, type]) => ({ sid, type }));
assert.deepEqual(summarizeDelivery(ev(["a", "wa_sent"])), { status: "sent", voiceSent: false });
assert.deepEqual(summarizeDelivery(ev(["a", "wa_read"], ["a", "wa_delivered"], ["a", "wa_sent"])), { status: "read", voiceSent: false });
assert.deepEqual(summarizeDelivery(ev(["a", "wa_failed"], ["a", "wa_delivered"], ["a", "wa_sent"])), { status: "failed", voiceSent: false });
// Only the latest send counts; an older message's read does not leak in. Voice flag is independent.
assert.deepEqual(summarizeDelivery(ev(["v", "wa_voice_sent"], ["b", "wa_sent"], ["a", "wa_read"], ["a", "wa_sent"])), { status: "sent", voiceSent: true });
console.log("whatsapp-check: ok");
