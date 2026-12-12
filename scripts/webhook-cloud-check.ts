/**
 * Post-deployment verification of the WhatsApp webhook against a REAL Cloud Run revision and REAL Firestore.
 * Uses only synthetic data in an isolated test-* namespace, signs with a SELF-TEST secret (never Meta's).
 *
 *   WEBHOOK_URL=https://<revision-url>/api/webhooks/whatsapp \
 *   WEBHOOK_APP_SECRET_FILE=... WEBHOOK_REF_SECRET_FILE=... \
 *   PARCHI_FIRESTORE_PROJECT_ID=parchi-ai-2026 PARCHI_DATA_ENV=test-webhook-selftest \
 *   npx tsx --conditions=react-server scripts/webhook-cloud-check.ts
 * Secrets are read from files and never printed.
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { Firestore } from "@google-cloud/firestore";
import { FirestoreBackend } from "../lib/data/backends/firestore";
import { ParchiRepositories } from "../lib/data/repository";
import { newId } from "../lib/data/models";
import { parseTranscript } from "../lib/parser";
import { confirmCandidate, viewMatch } from "../lib/medicines/draftMatch";
import { fingerprint } from "../lib/validate";
import { makeReminderRef } from "../lib/whatsapp/security";

const URL_ = process.env.WEBHOOK_URL!;
const APP = readFileSync(process.env.WEBHOOK_APP_SECRET_FILE!, "utf8").trim();
const REF = readFileSync(process.env.WEBHOOK_REF_SECRET_FILE!, "utf8").trim();
const projectId = process.env.PARCHI_FIRESTORE_PROJECT_ID!;
const ns = process.env.PARCHI_DATA_ENV!;
assert.ok(URL_ && APP && REF && projectId && /^test-/.test(ns), "configuration");

const sign = (b: string, s = APP) => `sha256=${createHmac("sha256", s).update(Buffer.from(b)).digest("hex")}`;
const env = (messages: object[] = [], statuses: object[] = []) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "WABA-SYNTHETIC", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: "PNID-SYNTHETIC" }, ...(messages.length && { messages }), ...(statuses.length && { statuses }) } }] }] });
const post = async (body: string, sig: string | null = sign(body)) => {
  const res = await fetch(URL_, { method: "POST", headers: { "content-type": "application/json", ...(sig ? { "x-hub-signature-256": sig } : {}) }, body });
  return { status: res.status, json: await res.json().catch(() => null) as { results?: Record<string, number> } | null };
};
const ok = (l: string) => console.log(`  ok  ${l}`);

async function main() {
  const backend = new FirestoreBackend(new Firestore({ projectId, ignoreUndefinedProperties: true }), ns);
  const repos = new ParchiRepositories(backend);
  await backend.clear();

  // synthetic consented patient + confirmed prescription + accepted reminder schedule
  const pid = newId("p");
  await repos.patients.upsert({ id: pid, name: "Cloud Selftest (Synthetic)", age: 33, sex: "F", language: "hi", phone: "+91 90000 00091", consent: true, communicationConsent: true });
  const rxId = newId("rx");
  const d = parseTranscript("Paracetamol 650 mg ek tablet din mein do baar khane ke baad, teen din.").draft;
  d.medicines = d.medicines.map((m) => confirmCandidate(m, viewMatch(m).effective!.key));
  assert.ok((await repos.prescriptions.createDraft({ id: rxId, patientId: pid, source: "typed", parser: "deterministic", transcriptRaw: "x", transcriptEdited: "x", draft: d, unplaced: [], parserNotes: [] })).ok);
  assert.ok((await repos.prescriptions.confirm(rxId, { expectedFingerprint: fingerprint(d), idempotencyKey: newId("k").slice(2) })).ok);
  const acc = await repos.schedules.accept((await repos.schedules.list(rxId))[0].id, {});
  assert.ok(acc.ok);
  const ev = acc.events[0];
  ok("seeded synthetic patient, confirmed prescription and accepted schedule in Firestore namespace " + ns);

  // signature checks against the deployed revision
  const st = env([], [{ id: "wamid.CLOUD.OUT1", status: "delivered", timestamp: "1797300000", recipient_id: "919000000091" }]);
  let r = await post(st); assert.equal(r.status, 200); ok(`correctly signed status POST -> 200`);
  assert.equal((await post(st, sign(st, "wrong-secret"))).status, 401); ok("invalid signature -> 401");
  assert.equal((await post(st, null)).status, 401); ok("missing signature -> 401");
  assert.equal((await post(st.replace("delivered", "read"), sign(st))).status, 401); ok("tampered body -> 401");
  r = await post(env([], [{ id: "wamid.CLOUD.OUT1", status: "read", timestamp: "1797300060", recipient_id: "919000000091" }])); assert.equal(r.status, 200);

  // signed interactive reply bound to the dose event -> PatientResponse; then duplicate retries
  const btn = env([{ id: "wamid.CLOUD.IN1", from: "919000000091", timestamp: "1797300100", type: "interactive", interactive: { type: "button_reply", button_reply: { id: makeReminderRef(ev.id, "TAKEN", REF), title: "Taken" } } }]);
  r = await post(btn); assert.equal(r.status, 200); assert.equal(r.json?.results?.response_recorded, 1); ok("signed interactive TAKEN reply -> response_recorded");
  const dup = await Promise.all([post(btn), post(btn), post(btn)]);
  assert.ok(dup.every((x) => x.status === 200 && x.json?.results?.duplicate === 1)); ok("3 concurrent Meta-style retries -> 200, all duplicates");
  r = await post(env([{ id: "wamid.CLOUD.IN2", from: "919000000099", timestamp: "1797300200", type: "text", text: { body: "Taken" } }]));
  assert.equal(r.json?.results?.unmatched, 1); ok("text from an unregistered number -> unmatched (not guessed)");

  // read back from Firestore
  const events = await backend.listChannelEvents();
  const responses = await repos.responses.listForPatient(pid);
  assert.equal(events.filter((e) => e.providerMessageId === "wamid.CLOUD.IN1").length, 1);
  assert.deepEqual(events.filter((e) => e.providerMessageId === "wamid.CLOUD.OUT1").map((e) => e.providerStatus).sort(), ["delivered", "read"]);
  assert.equal(responses.length, 1); assert.equal(responses[0].response, "taken"); assert.equal(responses[0].doseEventId, ev.id); assert.equal(responses[0].responseChannel, "whatsapp");
  assert.ok(!JSON.stringify(events).includes("919000000091") && !JSON.stringify(events).includes("Taken\""), "no phone numbers / text stored");
  ok(`Firestore: ${events.length} channel events (1 per message / status transition), exactly 1 PatientResponse (taken, dose event linked), no phone numbers or text stored`);

  await backend.clear();
  ok(`synthetic namespace ${ns} deleted`);
  console.log("CLOUD WEBHOOK CHECK PASSED");
}
main().catch((e) => { console.error(e); process.exit(1); });
