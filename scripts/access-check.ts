/** parchi-ai-whn: ONE shared verification helper (number matches patient/caregiver AND correct PIN). Offline: fakes only. */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyAccess, sameNumber, tail10, type AccessCodeRow, type AccessEventInput, type PatientAccess, type VerifyDeps } from "../lib/access/verify";
import { CaregiverInputSchema, MAX_CAREGIVERS } from "../lib/caregivers";
import { CALLER_FAIL_LIMIT, CODE_FAIL_LIMIT } from "../lib/inbound/flow";
import { shapeAccess } from "../lib/activity";

const hash = (c: string) => createHmac("sha256", "k").update(c).digest("hex");
const NOW = new Date("2026-01-01T12:00:00Z");
const PATIENT = "9000000001", CAREGIVER = "9000000002", STRANGER = "9000000003";
const FAIL = ["code_not_found", "code_expired", "code_revoked"];

function world(over: { consent?: boolean; cgConsent?: boolean; current?: boolean; noPrescription?: boolean } = {}) {
  const events: AccessEventInput[] = [];
  const row: AccessCodeRow = { code: hash("123456"), expiresAt: null, revokedAt: null, revisionId: "rev1", prescriptionId: "rx1", patientId: "p1", current: over.current ?? true };
  const access: PatientAccess = { patientId: "p1", phone: PATIENT, consent: over.consent ?? true, caregivers: [{ id: "c1", number: `+91 ${CAREGIVER}`, consent: over.cgConsent ?? true }] };
  const deps: VerifyDeps = {
    lookupCode: async (h) => (h === row.code ? row : null),
    recentFailures: async (c, k) => ({ code: events.filter((e) => c && e.codeHash === c && FAIL.includes(e.type)).length, caller: events.filter((e) => k && e.callerHash === k && FAIL.includes(e.type)).length }),
    callFailures: async (sid) => events.filter((e) => e.callSid === sid && FAIL.includes(e.type)).length,
    recordAccessEvent: async (e) => { events.push(e); },
    getPatientAccess: async (id) => (id === "p1" ? access : null),
    findPatientsByNumber: async (n) => (sameNumber(n, PATIENT) ? ["p1"] : []),
    currentPrescriptionForPatient: async () => (over.noPrescription ? null : { prescriptionId: "rx1", revisionId: "rev1" }),
    hashCode: hash, callerSecret: "cs", now: NOW,
  };
  return { deps, events, types: () => events.map((e) => e.type) };
}
const base = { channel: "whatsapp" as const, sessionId: "s1", language: "hi" };

async function main() {
  assert.ok(sameNumber("+91 90000 00001", "9000000001")); assert.ok(!sameNumber("9000000001", "9000000002")); assert.equal(tail10("+91 90000-00001"), "9000000001");

  // patient number + correct PIN
  { const w = world(); const r = await verifyAccess(w.deps, { ...base, number: PATIENT, pin: "123456" });
    assert.ok(r.ok && r.via === "patient" && r.pinVerified && r.revisionId === "rev1" && r.prescriptionId === "rx1"); assert.deepEqual(w.types(), ["code_ok"]);
    assert.ok(!JSON.stringify(w.events).includes(PATIENT) && !JSON.stringify(w.events).includes("123456"), "no number or PIN in events"); }
  // caregiver number + correct PIN
  { const w = world(); const r = await verifyAccess(w.deps, { ...base, number: `91${CAREGIVER}`, pin: "123456" }); assert.ok(r.ok && r.via === "caregiver" && r.caregiverId === "c1"); }
  // caregiver without consent / removed: not verified, flagged
  { const w = world({ cgConsent: false }); const r = await verifyAccess(w.deps, { ...base, number: CAREGIVER, pin: "123456" }); assert.ok(!r.ok && r.reason === "number_not_registered"); assert.ok(w.types().includes("unknown_sender")); }
  // unknown number + CORRECT PIN: refused and flagged against the patient's revision (visible in the activity feed)
  { const w = world(); const r = await verifyAccess(w.deps, { ...base, number: STRANGER, pin: "123456" });
    assert.ok(!r.ok && r.reason === "number_not_registered"); const f = w.events.find((e) => e.type === "unknown_sender"); assert.ok(f && f.revisionId === "rev1" && !w.types().includes("code_ok"));
    const feed = shapeAccess(w.events.map((e) => ({ callSid: e.callSid, type: e.type, createdAt: NOW }))); assert.equal(feed[0].events[0].label, "Unregistered number tried to get this prescription"); assert.equal(feed[0].events[0].tone, "red"); }
  // wrong / malformed PIN
  for (const pin of ["654321", "12345", "abcdef"]) { const w = world(); const r = await verifyAccess(w.deps, { ...base, number: PATIENT, pin }); assert.ok(!r.ok); assert.ok(w.types().includes("code_not_found")); }
  // expired / revoked / superseded
  { const w = world(); const row = await w.deps.lookupCode(hash("123456")); row!.expiresAt = new Date(NOW.getTime() - 1); assert.ok(!(await verifyAccess(w.deps, { ...base, number: PATIENT, pin: "123456" })).ok); assert.deepEqual(w.types(), ["code_expired"]); }
  { const w = world({ current: false }); const r = await verifyAccess(w.deps, { ...base, number: PATIENT, pin: "123456" }); assert.ok(!r.ok && r.reason === "revoked"); }
  // call binding: a PIN of another prescription is simply wrong
  { const w = world(); const r = await verifyAccess(w.deps, { ...base, channel: "call", number: PATIENT, pin: "123456", prescriptionId: "rx-other" }); assert.ok(!r.ok && r.reason === "wrong_code"); }
  // number only (no PIN): ONLY the patient's own number on a channel that allows it; caregivers and strangers need the PIN
  { const w = world(); const r = await verifyAccess(w.deps, { ...base, number: PATIENT, pin: null, patientNumberSufficient: true });
    assert.ok(r.ok && r.via === "patient" && !r.pinVerified && r.codeHash === null);
    for (const n of [CAREGIVER, STRANGER]) { const x = await verifyAccess(w.deps, { ...base, number: n, pin: null, patientNumberSufficient: true }); assert.ok(!x.ok && x.reason === "pin_required"); }
    const y = await verifyAccess(w.deps, { ...base, number: PATIENT, pin: null }); assert.ok(!y.ok, "a channel that does not opt in always needs the PIN"); }
  // consent (STOP) blocks the WhatsApp channel; no prescription blocks number-only
  { const w = world({ consent: false }); assert.ok(!(await verifyAccess(w.deps, { ...base, number: PATIENT, pin: null, patientNumberSufficient: true, requirePatientConsent: true })).ok);
    assert.ok(!(await verifyAccess(w.deps, { ...base, number: PATIENT, pin: "123456", requirePatientConsent: true })).ok); }
  { const w = world({ noPrescription: true }); const r = await verifyAccess(w.deps, { ...base, number: PATIENT, pin: null, patientNumberSufficient: true }); assert.ok(!r.ok && r.reason === "no_prescription"); }
  // lockouts are shared with the inbound line: per code and per caller
  { const w = world(); for (let i = 0; i < CODE_FAIL_LIMIT; i++) w.events.push({ callSid: `o${i}`, type: "code_not_found", codeHash: hash("123456"), callerHash: `c${i}` });
    const r = await verifyAccess(w.deps, { ...base, number: PATIENT, pin: "123456" }); assert.ok(!r.ok && r.reason === "locked"); assert.ok(w.types().includes("code_locked")); }
  { const w = world(); await verifyAccess(w.deps, { ...base, number: PATIENT, pin: "000000" }); const callerHash = w.events[0].callerHash!; w.events.length = 0;
    for (let i = 0; i < CALLER_FAIL_LIMIT; i++) w.events.push({ callSid: `o${i}`, type: "code_not_found", codeHash: `h${i}`, callerHash });
    assert.ok(!(await verifyAccess(w.deps, { ...base, number: PATIENT, pin: "123456" })).ok); assert.ok(w.types().includes("caller_locked"));
    assert.ok(!(await verifyAccess(w.deps, { ...base, number: PATIENT, pin: null, patientNumberSufficient: true })).ok, "a locked caller gets nothing even by number"); }
  // a signed grant from an earlier PIN is re-validated (current revision, registered number), not trusted
  { const w = world(); const ok = await verifyAccess(w.deps, { ...base, number: CAREGIVER, pin: null, grantedCodeHash: hash("123456"), patientNumberSufficient: true }); assert.ok(ok.ok && ok.via === "caregiver");
    const stranger = await verifyAccess(w.deps, { ...base, number: STRANGER, pin: null, grantedCodeHash: hash("123456"), patientNumberSufficient: true }); assert.ok(!stranger.ok);
    const w2 = world({ current: false }); assert.ok(!(await verifyAccess(w2.deps, { ...base, number: CAREGIVER, pin: null, grantedCodeHash: hash("123456") })).ok); }

  // caregiver input validation (doctor API + UI)
  assert.ok(CaregiverInputSchema.safeParse({ name: " Asha ", relationship: "daughter", phone: "+91 98765 43210", consent: true }).success);
  for (const bad of [{ consent: false }, { consent: undefined }, { name: "" }, { relationship: "" }, { phone: "12345" }]) assert.ok(!CaregiverInputSchema.safeParse({ name: "A", relationship: "son", phone: "9876543210", consent: true, ...bad }).success, JSON.stringify(bad));
  assert.equal(MAX_CAREGIVERS, 5);
  console.log("access-check: all assertions passed");
}
main().catch((e) => { console.error(e); process.exit(1); });
