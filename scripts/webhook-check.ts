/**
 * Meta WhatsApp webhook — verification, signatures, intents, patient/dose linking, idempotency, statuses.
 *   npm run test:webhook                                    in-memory (offline, synthetic data)
 *   PARCHI_TEST_POSTGRES=1 POSTGRES_DB_URL=... also against real Postgres (throwaway namespace)
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { MemoryBackend } from "../lib/data/backends/memory";
import { ParchiRepositories, type StorageBackend } from "../lib/data/repository";
import { newId } from "../lib/data/models";
import { parseTranscript } from "../lib/parser";
import { confirmCandidate, viewMatch } from "../lib/medicines/draftMatch";
import { fingerprint } from "../lib/validate";
import { handleNotification, handleVerify } from "../lib/whatsapp/handler";
import { makeReminderRef } from "../lib/whatsapp/security";
import { classifyReply } from "../lib/responses/intent";

const APP_SECRET = "synthetic-test-app-secret-not-a-meta-secret";
const REF_SECRET = "synthetic-test-reference-secret-0123456789abcdef";
const VERIFY = "synthetic-verify-token-0123456789";
const PHONE_A = "+91 90000 00071", WA_A = "919000000071";
const PHONE_B = "+91 90000 00072", WA_B = "919000000072";
let n = 0;
const ok = (l: string) => { n++; console.log(`  ok ${String(n).padStart(2)}  ${l}`); };
const sign = (body: string, secret = APP_SECRET) => `sha256=${createHmac("sha256", secret).update(Buffer.from(body)).digest("hex")}`;
const env = (messages: object[] = [], statuses: object[] = []) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "WABA-SYNTHETIC", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: "PNID-SYNTHETIC" }, ...(messages.length && { messages }), ...(statuses.length && { statuses }) } }] }] });
const textMsg = (id: string, from: string, body: string) => ({ id, from, timestamp: "1797300000", type: "text", text: { body } });
const btnMsg = (id: string, from: string, payload: string) => ({ id, from, timestamp: "1797300000", type: "interactive", interactive: { type: "button_reply", button_reply: { id: payload, title: "x" } } });

// ---------------------------------------------------------------- GET verification (1-3)
{
  const p = (o: Record<string, string>) => new URLSearchParams(o);
  const good = handleVerify(p({ "hub.mode": "subscribe", "hub.verify_token": VERIFY, "hub.challenge": "1158201444" }), VERIFY);
  assert.deepEqual([good.status, good.body, good.contentType], [200, "1158201444", "text/plain"]); ok("valid GET verification echoes hub.challenge as text/plain");
  assert.equal(handleVerify(p({ "hub.mode": "subscribe", "hub.verify_token": "wrong", "hub.challenge": "1" }), VERIFY).status, 403);
  assert.ok(!handleVerify(p({ "hub.mode": "subscribe", "hub.verify_token": "wrong", "hub.challenge": "1" }), VERIFY).body.includes(VERIFY)); ok("wrong verify token → 403 (token never echoed)");
  for (const q of [{}, { "hub.mode": "subscribe", "hub.verify_token": VERIFY }, { "hub.verify_token": VERIFY, "hub.challenge": "1" }, { "hub.mode": "unsubscribe", "hub.verify_token": VERIFY, "hub.challenge": "1" }]) assert.equal(handleVerify(p(q), VERIFY).status, 403);
  assert.equal(handleVerify(p({ "hub.mode": "subscribe", "hub.verify_token": VERIFY, "hub.challenge": "1" }), null).status, 403, "fails closed without a configured token");
  ok("missing verification fields / wrong mode / unconfigured token → 403");
}
// ---------------------------------------------------------------- intents (10-13 classification)
for (const [t, i] of [["Taken", "TAKEN"], ["Dawai le li", "TAKEN"], ["Abhi nahi li", "NOT_YET"], ["Not yet", "NOT_YET"], ["Help", "NEED_HELP"], ["Doctor se baat karni hai", "NEED_HELP"], ["ok", "UNKNOWN"], ["le li par help chahiye", "UNKNOWN"], ["👍", "UNKNOWN"]] as const)
  assert.equal(classifyReply(t), i, t);

async function contract(label: string, mk: () => StorageBackend) {
  let clock = "2026-12-13T00:00:00.000Z"; // 05:30 IST
  const backend = mk();
  const repos = new ParchiRepositories(backend, () => clock);
  const deps = { appSecret: APP_SECRET, refSecret: REF_SECRET, repos, now: () => clock };
  const post = (body: string, sig: string | null = sign(body)) => handleNotification(new Uint8Array(Buffer.from(body)), sig, deps);
  const responses = async () => (await repos.responses.listForPatient(pidA)).length;

  // synthetic patients (A consented, B different number), confirmed prescription with an accepted schedule
  const pidA = newId("p"), pidB = newId("p");
  await repos.patients.upsert({ id: pidA, name: "Kiran Joshi (Synthetic)", age: 45, sex: "F", language: "hi", phone: PHONE_A, consent: true, communicationConsent: true });
  await repos.patients.upsert({ id: pidB, name: "Vikas Rao (Synthetic)", age: 50, sex: "M", language: "hi", phone: PHONE_B, consent: true, communicationConsent: true });
  const rxId = newId("rx");
  const d = parseTranscript("Paracetamol 650 mg ek tablet din mein do baar khane ke baad, teen din.").draft;
  d.medicines = d.medicines.map((m) => confirmCandidate(m, viewMatch(m).effective!.key));
  assert.ok((await repos.prescriptions.createDraft({ id: rxId, patientId: pidA, source: "typed", parser: "deterministic", transcriptRaw: "x", transcriptEdited: "x", draft: d, unplaced: [], parserNotes: [] })).ok);
  assert.ok((await repos.prescriptions.confirm(rxId, { expectedFingerprint: fingerprint(d), idempotencyKey: newId("k").slice(2) })).ok);
  const sched = (await repos.schedules.list(rxId))[0];
  const acc = await repos.schedules.accept(sched.id, {});
  assert.ok(acc.ok);
  const [ev1, ev2] = acc.events;

  // 4. valid signed POST (status) ; 5-7 signature failures
  const stBody = env([], [{ id: "wamid.SYN.OUT1", status: "delivered", timestamp: "1797300000", recipient_id: WA_A }]);
  let r = await post(stBody); assert.equal(r.status, 200);
  ok(`[${label}] valid signed POST accepted (200)`);
  assert.equal((await post(stBody, sign(stBody, "some-other-secret"))).status, 401); ok(`[${label}] invalid signature → 401`);
  assert.equal((await post(stBody, null)).status, 401); assert.equal((await post(stBody, "sha256=zz")).status, 401); ok(`[${label}] missing / malformed signature → 401`);
  assert.equal((await post(stBody.replace("delivered", "read"), sign(stBody))).status, 401); ok(`[${label}] tampered payload (signature of original) → 401`);

  // 15. delivery and read statuses are separate records; never adherence
  r = await post(env([], [{ id: "wamid.SYN.OUT1", status: "read", timestamp: "1797300050", recipient_id: WA_A }]));
  r = await post(env([], [{ id: "wamid.SYN.OUT1", status: "read", timestamp: "1797300050", recipient_id: WA_A }]));
  assert.equal(JSON.parse(r.body).results.duplicate, 1);
  const st = (await backend.listChannelEvents()).filter((e) => e.providerMessageId === "wamid.SYN.OUT1");
  assert.deepEqual(st.map((e) => e.providerStatus).sort(), ["delivered", "read"]);
  assert.equal(await responses(), 0, "delivered/read never create a TAKEN response");
  ok(`[${label}] delivered + read stored as separate transitions; duplicates ignored; no adherence change`);

  // 8/10. free-text "Dawai le li" — associated only because exactly one valid reminder context exists
  r = await post(env([textMsg("wamid.SYN.IN0", WA_A, "Dawai le li")]));
  assert.equal(JSON.parse(r.body).results.unmatched, 1, "no reminder context yet → unmatched, not guessed");
  clock = new Date(Date.parse(ev1.scheduledAt) + 5 * 60_000).toISOString();
  const disp = await repos.dispatch.processDue(); assert.equal(disp.prepared.length, 1);
  r = await post(env([textMsg("wamid.SYN.IN1", WA_A, "Dawai le li")]));
  assert.equal(JSON.parse(r.body).results.response_recorded, 1);
  let resp = await repos.responses.listForPatient(pidA);
  assert.deepEqual(resp.map((x) => [x.response, x.doseEventId, x.responseChannel, x.intent]), [["taken", ev1.id, "whatsapp", "TAKEN"]]);
  ok(`[${label}] text “Dawai le li” → TAKEN, linked to the single active reminder's dose event`);

  // 14. duplicate delivery of the same inbound message
  r = await post(env([textMsg("wamid.SYN.IN1", WA_A, "Dawai le li")]));
  assert.equal(JSON.parse(r.body).results.duplicate, 1); assert.equal(await responses(), 1);
  const [x1, x2] = await Promise.all([post(env([textMsg("wamid.SYN.IN1", WA_A, "Dawai le li")])), post(env([textMsg("wamid.SYN.IN1", WA_A, "Dawai le li")]))]);
  assert.ok(x1.status === 200 && x2.status === 200); assert.equal(await responses(), 1);
  ok(`[${label}] duplicate and concurrent retries of the same message create no extra response`);

  // 13. ambiguous reply stays unresolved
  r = await post(env([textMsg("wamid.SYN.IN2", WA_A, "ok")]));
  assert.equal(JSON.parse(r.body).results.needs_clarification, 1); assert.equal(await responses(), 1);
  ok(`[${label}] ambiguous “ok” → needs_clarification, nothing recorded as taken/missed`);

  // 12. NEED_HELP → response + exactly one open follow-up alert
  r = await post(env([textMsg("wamid.SYN.IN3", WA_A, "Doctor se baat karni hai")]));
  assert.equal(JSON.parse(r.body).results.response_recorded, 1);
  const alerts = (await repos.alerts.list("open")).filter((a) => a.prescriptionId === rxId);
  assert.equal(alerts.length, 1); assert.equal(alerts[0].reason, "need_help");
  ok(`[${label}] “Doctor se baat karni hai” → NEED_HELP response + one open alert`);

  // 9/11. interactive button with a signed reference bound to dose event 2 → NOT_YET
  r = await post(env([btnMsg("wamid.SYN.IN4", WA_A, makeReminderRef(ev2.id, "NOT_YET", REF_SECRET))]));
  assert.equal(JSON.parse(r.body).results.response_recorded, 1);
  resp = await repos.responses.listForPatient(pidA);
  assert.ok(resp.some((x) => x.doseEventId === ev2.id && x.response === "not_taken" && x.intent === "NOT_YET"));
  ok(`[${label}] interactive button (signed ref) → NOT_YET on the exact dose event`);

  // 16. wrong patient / forged reference
  r = await post(env([btnMsg("wamid.SYN.IN5", WA_B, makeReminderRef(ev2.id, "TAKEN", REF_SECRET))]));
  assert.equal(JSON.parse(r.body).results.rejected_wrong_patient, 1);
  r = await post(env([btnMsg("wamid.SYN.IN6", WA_A, makeReminderRef(ev2.id, "TAKEN", "attacker-secret-attacker-secret-0000"))]));
  assert.equal(JSON.parse(r.body).results.rejected_invalid_reference, 1);
  r = await post(env([btnMsg("wamid.SYN.IN7", WA_A, "TAKEN")]));
  assert.equal(JSON.parse(r.body).results.rejected_invalid_reference, 1);
  r = await post(env([textMsg("wamid.SYN.IN8", "919999999999", "Taken")]));
  assert.equal(JSON.parse(r.body).results.unmatched, 1);
  assert.equal((await repos.responses.listForPatient(pidB)).length, 0);
  ok(`[${label}] another number, forged/plain payloads and unknown senders are rejected or left unmatched`);

  // unsupported message type handled safely (no content stored)
  r = await post(env([{ id: "wamid.SYN.IN9", from: WA_A, timestamp: "1797300000", type: "image", image: { id: "media-1" } }]));
  assert.equal(JSON.parse(r.body).results.unsupported_message_type, 1);
  ok(`[${label}] unsupported message type acknowledged and recorded as unsupported`);

  // 17. superseded revision cannot be updated
  const rx = (await repos.prescriptions.get(rxId))!;
  const edited = structuredClone(rx.draft); edited.medicines[0].duration_days = 2;
  assert.ok((await repos.prescriptions.patchDraft(rxId, { draft: edited })).ok);
  const before = await responses();
  const ev3 = acc.events.find((e) => Date.parse(e.scheduledAt) > Date.parse(clock))!;
  r = await post(env([btnMsg("wamid.SYN.IN10", WA_A, makeReminderRef(ev3.id, "TAKEN", REF_SECRET))]));
  assert.equal(JSON.parse(r.body).results.rejected_superseded, 1);
  r = await post(env([textMsg("wamid.SYN.IN11", WA_A, "Taken")]));
  assert.ok(JSON.parse(r.body).results.unmatched === 1 || JSON.parse(r.body).results.needs_clarification === 1);
  assert.equal(await responses(), before);
  ok(`[${label}] replies about a superseded prescription revision are rejected (no response recorded)`);

  // privacy: no message text or phone numbers in stored channel events
  const stored = JSON.stringify(await backend.listChannelEvents());
  for (const s of ["Dawai le li", "Doctor se baat", "9000000071", "919000000071"]) assert.ok(!stored.includes(s), `stored event contains ${s}`);
  ok(`[${label}] stored webhook events contain no message text or phone numbers`);

  // assistant hook: typed messages and voice notes are handed to `converse` AFTER the 200; buttons are recorded first, then acknowledged
  {
    const seen: string[] = []; const deferred: (() => Promise<unknown>)[] = [];
    const hooked = {
      ...deps,
      converse: async (m: { kind: string; id: string }) => { seen.push(`${m.kind}:${m.id}`); },
      afterButton: async (m: { id: string }, o: { processingStatus: string }) => { seen.push(`button:${m.id}:${o.processingStatus}`); },
      defer: (t: () => Promise<unknown>) => { deferred.push(t); },
    };
    const voice = { id: "wamid.SYN.AU1", from: WA_A, timestamp: "1797300000", type: "audio", audio: { id: "media-voice-1", mime_type: "audio/ogg; codecs=opus", voice: true } };
    const hb = env([textMsg("wamid.SYN.CV1", WA_A, "dawa"), voice, btnMsg("wamid.SYN.CV2", WA_A, "TAKEN")]);
    const hr = await handleNotification(new Uint8Array(Buffer.from(hb)), sign(hb), hooked as never);
    assert.equal(hr.status, 200); assert.equal(JSON.parse(hr.body).results.deferred, 3);
    assert.deepEqual(seen, [], "nothing conversational runs before the response");
    for (const t of deferred) await t();
    assert.deepEqual(seen, ["text:wamid.SYN.CV1", "audio:wamid.SYN.AU1", "button:wamid.SYN.CV2:rejected_invalid_reference"]);
    ok(`[${label}] assistant hook: text and voice note deferred to the assistant; button recorded, then acknowledged`);
  }
  return backend;
}

async function main() {
  // config / transport guards
  const body = env([], [{ id: "x", status: "sent" }]);
  assert.equal((await handleNotification(new Uint8Array(Buffer.from(body)), sign(body), { appSecret: null, refSecret: REF_SECRET, repos: null })).status, 503);
  ok("POST fails closed (503) when the Meta App Secret is not configured");
  const big = "x".repeat(300 * 1024);
  assert.equal((await handleNotification(new Uint8Array(Buffer.from(big)), sign(big), { appSecret: APP_SECRET, refSecret: REF_SECRET, repos: new ParchiRepositories(new MemoryBackend()) })).status, 413);
  const other = JSON.stringify({ object: "page", entry: [] });
  assert.equal((await handleNotification(new Uint8Array(Buffer.from(other)), sign(other), { appSecret: APP_SECRET, refSecret: REF_SECRET, repos: new ParchiRepositories(new MemoryBackend()) })).status, 200);
  ok("oversized body → 413; signed non-WhatsApp object acknowledged without processing");

  await contract("memory", () => new MemoryBackend());
  if (process.env.PARCHI_TEST_POSTGRES === "1") {
    assert.ok(process.env.POSTGRES_DB_URL);
    const { PostgresBackend, parchiPool } = await import("../lib/data/backends/postgres");
    const ns = `test-wa-${Date.now().toString(36)}`;
    const b = await contract(`postgres:${ns}`, () => new PostgresBackend(parchiPool(), ns));
    await b.clear();
    console.log(`POSTGRES TEST NAMESPACE ${ns} DELETED`);
    await parchiPool().end();
  }
  console.log(`WHATSAPP WEBHOOK CHECKS PASSED (${n})`);
}
main().catch((e) => { console.error(e); process.exit(1); });
