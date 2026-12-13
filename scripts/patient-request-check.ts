/** parchi-ai-jqr: WhatsApp "send my prescription" + language choice. Offline: fake deps, no DB / Meta / ElevenLabs calls. */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { sameNumber, type AccessCodeRow, type AccessEventInput, type PatientAccess } from "../lib/access/verify";
import { shapeAccess } from "../lib/activity";
import { LANGUAGE_CODES } from "../lib/languages";
import { handleNotification } from "../lib/whatsapp/handler";
import { languageChooserPayload, languageTapId, parseRequestId, signLangGrant, verifyLangGrant } from "../lib/whatsapp/interactive";
import { REPLY, classifyPatientRequest, handlePatientRequest, type Delivery, type RequestDeps } from "../lib/whatsapp/patientRequest";
import type { InboundMessage } from "../lib/whatsapp/envelope";
import { CALLER_FAIL_LIMIT } from "../lib/inbound/flow";

const hash = (c: string) => createHmac("sha256", "k").update(c).digest("hex");
const NOW = new Date("2026-01-01T12:00:00Z");
const PATIENT = "919000000001", CAREGIVER = "919000000002", STRANGER = "919000000003";
const SECRET_TEXT = "SECRET-HEALTH-TEXT paracetamol 650 mg", CLIP = Buffer.from("fake-mp3");
const FAIL = ["code_not_found", "code_expired", "code_revoked"];
const text = (id: string, from: string, body: string): InboundMessage => ({ kind: "text", id, from, timestamp: null, text: body, contextId: null });
const tap = (id: string, from: string, payload: string): InboundMessage => ({ kind: "button", id, from, timestamp: null, payload, contextId: null });

function world(over: { consent?: boolean; current?: boolean; clip?: boolean; allowed?: string[]; delivery?: "ok" | "gone" } = {}) {
  const events: AccessEventInput[] = [];
  const sent: { to: string; payload: Record<string, unknown> }[] = [];
  const voice: { to: string; filename: string }[] = [];
  const clipLangs: string[] = [];
  const row: AccessCodeRow = { code: hash("123456"), expiresAt: null, revokedAt: null, revisionId: "rev1", prescriptionId: "rx1", patientId: "p1", current: over.current ?? true };
  const access: PatientAccess = { patientId: "p1", phone: `+${PATIENT}`, consent: over.consent ?? true, caregivers: [{ id: "c1", number: CAREGIVER, consent: true }] };
  const deps: RequestDeps = {
    lookupCode: async (h) => (h === row.code ? row : null),
    recentFailures: async (c, k) => ({ code: events.filter((e) => c && e.codeHash === c && FAIL.includes(e.type)).length, caller: events.filter((e) => k && e.callerHash === k && FAIL.includes(e.type)).length }),
    recordAccessEvent: async (e) => { events.push(e); },
    getPatientAccess: async (id) => (id === "p1" ? access : null),
    findPatientsByNumber: async (n) => (sameNumber(n, PATIENT) ? ["p1"] : []),
    currentPrescriptionForPatient: async () => ({ prescriptionId: "rx1", revisionId: "rev1" }),
    hashCode: hash, callerSecret: "cs", now: NOW,
    sessionSeen: async (sid) => events.some((e) => e.callSid === sid),
    loadDelivery: async ({ language }): Promise<Delivery | null> => over.delivery === "gone" ? null : ({
      language: language ?? "hi", text: `${SECRET_TEXT} [${language ?? "hi"}]`,
      clip: async () => { clipLangs.push(language ?? "hi"); return over.clip === false ? null : { data: CLIP, mimeType: "audio/mpeg" }; },
    }),
    sendPayload: async (payload) => { sent.push({ to: String(payload.to), payload }); },
    sendVoice: async (to, _c, filename) => { voice.push({ to, filename }); },
    canSendTo: (n) => (over.allowed ?? [PATIENT, CAREGIVER, STRANGER]).includes(n),
  };
  return { deps, events, sent, voice, clipLangs, types: () => events.map((e) => e.type), leaks: () => JSON.stringify(sent).includes("SECRET-HEALTH-TEXT") || voice.length > 0 };
}
const run = (w: ReturnType<typeof world>, id: string, from: string, body: string) => { const m = text(id, from, body); return handlePatientRequest(w.deps, m, classifyPatientRequest(m)!); };

async function main() {
  // ---- classification: ours vs the existing reminder-reply flow
  for (const [t, kind] of [["send my prescription", "send"], ["Prescription", "send"], ["मेरी पर्ची भेजो", "send"], ["123456", "send"], ["PIN 123 456".replace(/ (?=\d{3} )/, " ").replace("123 456", "123456"), "send"], ["language", "language_menu"], ["भाषा", "language_menu"]] as const)
    assert.equal(classifyPatientRequest(text("m", PATIENT, t))?.kind, kind, t);
  assert.deepEqual(classifyPatientRequest(text("m", PATIENT, "Marathi")), { kind: "language", lang: "mr", grant: null, pin: null });
  assert.equal(classifyPatientRequest(text("m", PATIENT, "my prescription 123456"))?.kind === "send" && (classifyPatientRequest(text("m", PATIENT, "my prescription 123456")) as { pin: string }).pin, "123456");
  for (const t of ["1", "2", "taken", "help", "stop", "hello there", "take 1234567 tablets daily", "x".repeat(300)]) assert.equal(classifyPatientRequest(text("m", PATIENT, t)), null, t);
  assert.equal(classifyPatientRequest(tap("m", PATIENT, "listen:rev1")), null); assert.equal(classifyPatientRequest(tap("m", PATIENT, "pr1.abc.def")), null);
  assert.deepEqual(classifyPatientRequest(tap("m", PATIENT, "rxreq:lang:en")), { kind: "language", lang: "en", grant: null, pin: null });
  assert.equal(classifyPatientRequest(tap("m", PATIENT, "rxreq:lang:kn")), null, "a disabled language is not accepted");
  assert.equal(parseRequestId("rxreq:lang:mr:abc.def")?.kind, "language"); assert.equal(parseRequestId("rxreq:nope"), null); assert.equal(parseRequestId("x".repeat(300)), null);

  // ---- interactive payloads: <= 3 choices are reply buttons, more is a list; current language is not offered again
  {
    const p = languageChooserPayload(PATIENT, [...LANGUAGE_CODES], "hi", "G")! as { interactive: { type: string; action: { buttons: { reply: { id: string; title: string } }[] } } };
    assert.equal(p.interactive.type, "button"); assert.deepEqual(p.interactive.action.buttons.map((b) => b.reply.id), ["rxreq:lang:mr:G", "rxreq:lang:en:G"]); assert.ok(p.interactive.action.buttons.every((b) => b.reply.title.length <= 20));
    const many = languageChooserPayload(PATIENT, [...LANGUAGE_CODES], "hi", null, 1)! as { interactive: { type: string } }; assert.equal(many.interactive.type, "list");
    assert.equal(languageChooserPayload(PATIENT, ["hi"], "hi", null), null);
    assert.ok(languageTapId("mr", signLangGrant(hash("123456"), "c".repeat(64), "cs")).length < 256, "tap id fits Meta's 256-char limit");
  }
  // ---- grant: bound to the sender, tamper-proof, expiring
  {
    const g = signLangGrant(hash("123456"), "a".repeat(64), "cs", NOW.getTime());
    assert.equal(verifyLangGrant(g, "a".repeat(64), "cs", NOW.getTime()), hash("123456"));
    assert.equal(verifyLangGrant(g, "b".repeat(64), "cs", NOW.getTime()), null, "another sender cannot use it"); assert.equal(verifyLangGrant(g, "a".repeat(64), "other", NOW.getTime()), null);
    assert.equal(verifyLangGrant(g, "a".repeat(64), "cs", NOW.getTime() + 21 * 60_000), null, "expires"); assert.equal(verifyLangGrant(g + "x", "a".repeat(64), "cs", NOW.getTime()), null); assert.equal(verifyLangGrant(null, "a", "cs"), null);
  }

  // ---- verified patient number, no PIN: text + voice note in the patient's language, then the language chooser; logged
  {
    const w = world(); assert.equal(await run(w, "m1", PATIENT, "send my prescription"), "delivered");
    assert.equal(w.sent.length, 3 - 1); assert.ok(w.sent[0].payload.type === "text" && JSON.stringify(w.sent[0].payload).includes("650 mg [hi]"));
    assert.deepEqual(w.voice, [{ to: PATIENT, filename: "parchi-hi.mp3" }]); assert.equal((w.sent[1].payload as { type: string }).type, "interactive");
    assert.deepEqual(w.types(), ["wa_request", "wa_request_verified", "wa_text_sent", "wa_request_voice_sent", "wa_request_served"]);
    const feed = shapeAccess(w.events.filter((e) => e.revisionId).map((e) => ({ callSid: e.callSid, type: e.type, createdAt: NOW }))); assert.equal(feed[0].channel, "whatsapp"); assert.ok(feed[0].events.length >= 4, "request is visible in the activity feed");
    assert.ok(!JSON.stringify(w.events).includes(PATIENT), "no number in events");
    // duplicate delivery of the same Meta message: nothing is sent twice
    assert.equal(await run(w, "m1", PATIENT, "send my prescription"), "duplicate"); assert.equal(w.voice.length, 1);
  }
  // ---- language choice (tap) without a PIN from the patient's own number: voice in THAT language
  {
    const w = world(); const m = tap("m2", PATIENT, "rxreq:lang:mr"); assert.equal(await handlePatientRequest(w.deps, m, classifyPatientRequest(m)!), "delivered");
    assert.ok(JSON.stringify(w.sent[0].payload).includes("650 mg [mr]")); assert.deepEqual(w.clipLangs, ["mr"]); assert.deepEqual(w.voice, [{ to: PATIENT, filename: "parchi-mr.mp3" }]); assert.ok(w.events.some((e) => e.type === "wa_request_voice_sent" && e.language === "mr"));
    // the chooser after Marathi offers the others, not Marathi again
    assert.ok(!JSON.stringify(w.sent[1].payload).includes("rxreq:lang:mr"));
  }
  // ---- "language" text: only the chooser (no health text) for a verified sender
  { const w = world(); assert.equal(await run(w, "m3", PATIENT, "language"), "menu_sent"); assert.ok(!w.leaks()); assert.equal((w.sent[0].payload as { type: string }).type, "interactive"); }
  // ---- unknown number, no PIN: only the PIN prompt; NOTHING about the patient
  {
    const w = world(); assert.equal(await run(w, "u1", STRANGER, "send my prescription"), "pin_requested");
    assert.equal(w.sent.length, 1); assert.equal(JSON.stringify(w.sent[0].payload), JSON.stringify({ to: STRANGER, type: "text", text: { body: REPLY.pinPrompt, preview_url: false } })); assert.ok(!w.leaks());
    assert.equal(await run(w, "u1b", STRANGER, "prescription"), "pin_requested");
  }
  // ---- unknown number + WRONG PIN: generic refusal, failure counted
  { const w = world(); assert.equal(await run(w, "u2", STRANGER, "654321"), "refused"); assert.ok(!w.leaks()); assert.equal((w.sent[0].payload as { text: { body: string } }).text.body, REPLY.refused); assert.ok(w.types().includes("code_not_found")); }
  // ---- unknown number + CORRECT PIN: still refused (number must match the patient or a caregiver), same reply, flagged for the doctor
  {
    const w = world(); assert.equal(await run(w, "u3", STRANGER, "123456"), "refused");
    assert.ok(!w.leaks()); assert.equal((w.sent[0].payload as { text: { body: string } }).text.body, REPLY.refused, "indistinguishable from a wrong PIN");
    assert.ok(w.events.some((e) => e.type === "unknown_sender" && e.revisionId === "rev1"));
  }
  // ---- caregiver: needs the PIN; with it gets text + voice, and the chooser tap works through the grant
  {
    const w = world(); assert.equal(await run(w, "c1", CAREGIVER, "send my prescription"), "pin_requested"); assert.ok(!w.leaks());
    assert.equal(await run(w, "c2", CAREGIVER, "123456"), "delivered"); assert.ok(w.types().includes("wa_request_verified_caregiver")); assert.equal(w.voice.length, 1);
    const chooser = JSON.stringify(w.sent[w.sent.length - 1].payload); const id = /rxreq:lang:mr:[^"]+/.exec(chooser)![0];
    const m = tap("c3", CAREGIVER, id); assert.equal(await handlePatientRequest(w.deps, m, classifyPatientRequest(m)!), "delivered"); assert.deepEqual(w.clipLangs.slice(-1), ["mr"]);
    // the same tap from another number (forwarded id) is refused; a tampered grant is just "PIN first"
    const s = tap("c4", STRANGER, id); const before = w.voice.length; assert.equal(await handlePatientRequest(w.deps, s, classifyPatientRequest(s)!), "pin_requested"); assert.equal(w.voice.length, before);
    const t = tap("c5", CAREGIVER, id.slice(0, -2) + "xx"); assert.equal(await handlePatientRequest(w.deps, t, classifyPatientRequest(t)!), "pin_requested");
  }
  // ---- lockout after repeated bad PINs (shared with the phone line): even the right PIN is refused
  { const w = world(); for (let i = 0; i < CALLER_FAIL_LIMIT; i++) await run(w, `l${i}`, STRANGER, String(111110 + i)); const n = w.voice.length; assert.equal(await run(w, "lx", STRANGER, "123456"), "refused"); assert.equal(await run(w, "ly", PATIENT, "123456"), "delivered", "another sender is unaffected"); assert.equal(w.voice.length, n + 1); }
  // ---- superseded code, patient opted out (STOP), prescription gone, outbound allow-list
  { const w = world({ current: false }); assert.equal(await run(w, "s1", PATIENT, "123456"), "refused"); assert.ok(!w.leaks()); }
  { const w = world({ consent: false }); assert.equal(await run(w, "s2", PATIENT, "send my prescription"), "refused"); assert.ok(!w.leaks()); }
  { const w = world({ delivery: "gone" }); assert.equal(await run(w, "s3", PATIENT, "send my prescription"), "failed"); assert.ok(!w.leaks()); assert.ok(w.types().includes("wa_request_unavailable")); }
  { const w = world({ allowed: [] }); assert.equal(await run(w, "s4", PATIENT, "send my prescription"), "refused"); assert.equal(w.sent.length, 0); }
  // ---- no audio (TTS off / not ready): the text still goes out and the feed says so
  { const w = world({ clip: false }); assert.equal(await run(w, "a1", PATIENT, "send my prescription"), "text_only"); assert.equal(w.voice.length, 0); assert.ok(w.types().includes("wa_request_voice_unavailable")); }
  // ---- deferred mode (the webhook route): the marker is recorded before returning, the work runs later, a retry is a duplicate
  {
    const w = world(); const queue: (() => Promise<void>)[] = []; const m = text("d1", PATIENT, "prescription");
    await handlePatientRequest(w.deps, m, classifyPatientRequest(m)!, { defer: (f) => queue.push(f) });
    assert.deepEqual(w.types(), ["wa_request"]); assert.equal(w.sent.length, 0);
    assert.equal(await handlePatientRequest(w.deps, m, classifyPatientRequest(m)!, { defer: (f) => queue.push(f) }), "duplicate");
    for (const f of queue) await f(); assert.equal(w.voice.length, 1);
  }
  // ---- webhook integration: a claimed message skips reminder-reply processing; others still go there
  {
    const claimed: string[] = [];
    const APP = "synthetic-app-secret";
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "W", changes: [{ field: "messages", value: { messages: [{ id: "wamid.1", from: PATIENT, type: "text", text: { body: "send my prescription" } }] } }] }] });
    const sig = `sha256=${createHmac("sha256", APP).update(Buffer.from(body)).digest("hex")}`;
    const repos = { backend: { listPatients: async () => [], listDispatchAttempts: async () => [], transaction: async () => { throw new Error("must not run for a claimed message"); } } } as never;
    const r = await handleNotification(new Uint8Array(Buffer.from(body)), sig, { appSecret: APP, refSecret: "r".repeat(32), repos, patientRequests: { handle: async (m) => { claimed.push(m.id); return true; } } });
    assert.equal(r.status, 200); assert.deepEqual(claimed, ["wamid.1"]); assert.equal(JSON.parse(r.body).patientRequests, 1);
  }
  // fixed replies are health-free
  for (const m of Object.values(REPLY)) assert.ok(!/paracetamol|mg\b|tablet|dose/i.test(m));
  console.log("patient-request-check: all assertions passed");
}
main().catch((e) => { console.error(e); process.exit(1); });
