import assert from "node:assert/strict";
import { buildMessageText, classifyReply, eventTypeForStatus, normalizePhone, phoneTail, summarizeDelivery } from "../lib/whatsapp/format";
import { buildReminderMessage, formatReminderTime } from "../lib/whatsapp/reminderMessage";
import { readReminderRef } from "../lib/whatsapp/security";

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

// Dose reminder (Meta session message with reply buttons): signed per-intent refs, Meta limits, no clinical text.
{
  const secret = "s".repeat(40);
  for (const language of ["hi", "mr"] as const) {
    const m = buildReminderMessage({ doseEventId: "dose_123", scheduledAt: "2026-12-13T03:30:00.000Z", language, refSecret: secret });
    assert.equal(m.buttons.length, 3);
    assert.ok(m.body.length <= 1024 && m.body.includes(formatReminderTime("2026-12-13T03:30:00.000Z")));
    assert.ok(!/\b(mg|tablet|paracetamol)\b|गोली|गोळी/i.test(m.body), "reminder names no medicine or dose");
    assert.deepEqual(m.buttons.map((b) => readReminderRef(b.id, secret)), ["TAKEN", "NOT_YET", "NEED_HELP"].map((intent) => ({ doseEventId: "dose_123", intent })));
    for (const b of m.buttons) assert.ok([...b.title].length <= 20 && b.id.length <= 256);
    assert.equal(readReminderRef(m.buttons[0].id, "x".repeat(40)), null, "a ref signed with another secret is rejected");
  }
  assert.equal(formatReminderTime("2026-12-13T03:30:00.000Z").replace(/\s/g, " ").toLowerCase(), "9:00 am");
}
console.log("whatsapp-check: ok");
