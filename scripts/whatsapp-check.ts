import assert from "node:assert/strict";
import { buildMessageText, classifyReply, eventTypeForStatus, normalizePhone, phoneTail, summarizeDelivery } from "../lib/whatsapp/format";
import { buildReminderMessage, formatReminderTime } from "../lib/whatsapp/reminderMessage";
import { makePatientPickRef, makeQuickRef, readPatientPickRef, readQuickRef, readReminderRef } from "../lib/whatsapp/security";
import { ruleIntent, toReplyIntent } from "../lib/whatsapp/understand";
import { extractEvents } from "../lib/whatsapp/envelope";

assert.equal(normalizePhone("+91 98765-43210"), "919876543210");
assert.equal(normalizePhone("9876543210"), "919876543210");
assert.equal(phoneTail("+91 98765 43210"), "9876543210");

const text = buildMessageText([{ kind: "intro", text: "नमस्ते अनु जी।" }, { kind: "medicine", text: "1. Paracetamol 500 mg, 1 गोली." }], "hi");
assert.ok(text.includes("Paracetamol") && text.includes("STOP") && !text.includes("SAMPLE"));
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

// Understanding free patient messages (typed or transcribed voice notes). Unclear -> null (AI may label it, but an
// AI-only "taken" is never recorded). Dose words reuse the conservative classifier.
{
  const cases: [string, ReturnType<typeof ruleIntent>][] = [
    ["hi", "greeting"], ["Hello!", "greeting"], ["नमस्ते जी", "greeting"],
    ["dawa", "prescription"], ["meri dawai batao", "prescription"], ["दवा कैसे लेनी है?", "prescription"], ["doctor ne kya dawa likhi hai", "prescription"], ["माझी औषधे सांगा", "prescription"],
    ["maine dawai le li", "taken"], ["ले ली", "taken"], ["1", "taken"],
    ["abhi nahi li", "not_taken"], ["अभी नहीं", "not_taken"],
    ["mujhe madad chahiye", "need_help"], ["2", "need_help"], ["side effects ho rahe hain", "need_help"],
    ["STOP", "stop"], ["band karo", "stop"],
    ["kya main crocin le sakta hoon?", null], ["", "other"],
  ];
  for (const [t, want] of cases) assert.equal(ruleIntent(t), want, t);
  assert.equal(toReplyIntent("taken"), "TAKEN"); assert.equal(toReplyIntent("prescription"), "UNKNOWN");
  // Voice notes arrive as "audio" with only a media id.
  const ev = extractEvents({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { messages: [{ id: "wamid.A", from: "919999999999", type: "audio", audio: { id: "123456", mime_type: "audio/ogg; codecs=opus", voice: true } }] } }] }] } as never);
  assert.deepEqual(ev.messages[0], { kind: "audio", id: "wamid.A", from: "919999999999", timestamp: null, contextId: null, mediaId: "123456", mimeType: "audio/ogg; codecs=opus" });
}

// Shared-number "whose medicine?" picker: signed per patient (+ voice flag); wrong secret or tampering is rejected.
{
  const sec = "k".repeat(40);
  const ref = makePatientPickRef("p-asha", true, sec);
  assert.ok(ref.length <= 256);
  assert.deepEqual(readPatientPickRef(ref, sec), { patientId: "p-asha", voice: true });
  assert.deepEqual(readPatientPickRef(makePatientPickRef("p_x1", false, sec), sec), { patientId: "p_x1", voice: false });
  assert.equal(readPatientPickRef(ref, "z".repeat(40)), null);
  assert.equal(readPatientPickRef(ref.replace("pp1.", "pp1.A"), sec), null);
  assert.equal(readReminderRef(ref, sec), null, "a picker ref is never a dose reference");
}

// Buttons sent with the prescription (taken / help / listen): signed per patient + action; never a dose or picker ref.
{
  const sec = "q".repeat(40);
  for (const a of ["TAKEN", "HELP", "LISTEN"] as const) {
    const ref = makeQuickRef("p-vedant", a, sec);
    assert.ok(ref.length <= 256);
    assert.deepEqual(readQuickRef(ref, sec), { patientId: "p-vedant", action: a });
    assert.equal(readQuickRef(ref, "w".repeat(40)), null);
    assert.equal(readReminderRef(ref, sec), null); assert.equal(readPatientPickRef(ref, sec), null);
  }
  assert.equal(readQuickRef(makeQuickRef("p1", "TAKEN", sec).replace("qa1.", "qa1.x"), sec), null);
  assert.equal(readQuickRef(makePatientPickRef("p1", true, sec), sec), null);
}
console.log("whatsapp-check: ok");
