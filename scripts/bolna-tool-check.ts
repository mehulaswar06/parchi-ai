/** parchi-ai-tik: PIN-gated Bolna script tool. Offline: fake deps, no DB/network. */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { DENY_MESSAGE, bolnaToolAuthorized, parseToolInput, releaseScript, sameNumber, type ToolCodeRow, type ToolDeps } from "../lib/calls/bolnaTool";
import { CALLER_FAIL_LIMIT, CODE_FAIL_LIMIT, MAX_TRIES } from "../lib/inbound/flow";

const SECRET = "x".repeat(32), SCRIPT = "SECRET-HEALTH-SCRIPT paracetamol 650 mg";
const hash = (c: string) => createHmac("sha256", "k").update(c).digest("hex");
const NOW = new Date("2026-01-01T12:00:00Z");

function world(over: { codes?: Record<string, Partial<ToolCodeRow>>; stage?: string; ageMs?: number; patientPhone?: string; caregivers?: { id: string; number: string; consent: boolean }[] } = {}) {
  const events: { callSid: string; type: string; codeHash?: string | null; callerHash?: string | null }[] = [];
  const FAIL = ["code_not_found", "code_expired", "code_revoked"];
  const rows: Record<string, ToolCodeRow> = {};
  for (const [pin, o] of Object.entries(over.codes ?? { "123456": {} }))
    rows[hash(pin)] = { code: hash(pin), expiresAt: null, revokedAt: null, revisionId: "rev1", prescriptionId: "rx1", patientId: "p1", current: true, ...o };
  const deps: ToolDeps = {
    getCall: async (key) => key === "callkey1234" ? { key, callSid: "exec-1", to: "919000000099", prescriptionId: "rx1", stage: over.stage ?? "answered", language: "hi", createdAt: new Date(NOW.getTime() - (over.ageMs ?? 60_000)) } : null,
    lookupCode: async (h) => rows[h] ?? null,
    recentFailures: async (c, k) => ({ code: events.filter((e) => c && e.codeHash === c && FAIL.includes(e.type)).length, caller: events.filter((e) => k && e.callerHash === k && FAIL.includes(e.type)).length }),
    callFailures: async (sid) => events.filter((e) => e.callSid === sid && FAIL.includes(e.type)).length,
    recordAccessEvent: async (e) => { events.push(e); },
    getPatientAccess: async (id) => id === "p1" ? { patientId: "p1", phone: over.patientPhone ?? "9000000099", consent: true, caregivers: over.caregivers ?? [] } : null,
    findPatientsByNumber: async () => ["p1"], currentPrescriptionForPatient: async () => ({ prescriptionId: "rx1", revisionId: "rev1" }),
    getScript: async () => SCRIPT, hashCode: hash, callerSecret: "cs", now: NOW,
  };
  return { deps, events, types: () => events.map((e) => e.type) };
}
const input = (pin: string, extra: object = {}) => parseToolInput({ call_key: "callkey1234", pin, ...extra })!;
const leaks = (r: unknown) => JSON.stringify(r).includes("SECRET-HEALTH-SCRIPT");

async function main() {
// auth
assert.equal(bolnaToolAuthorized(SECRET, `Bearer ${SECRET}`, null), true);
assert.equal(bolnaToolAuthorized(SECRET, null, SECRET), true);
for (const [a, b] of [[null, null], ["Bearer nope", null], [null, "nope"], ["", ""]] as const) assert.equal(bolnaToolAuthorized(SECRET, a, b), false);
assert.equal(bolnaToolAuthorized("short", "Bearer short", null), false);
assert.equal(bolnaToolAuthorized("", "Bearer ", ""), false);

// parsing
assert.equal(parseToolInput(null), null); assert.equal(parseToolInput([]), null); assert.equal(parseToolInput({ pin: "123456" }), null);
assert.equal(parseToolInput({ call_key: "short", pin: "1" }), null);
assert.equal(parseToolInput({ call_key: "callkey1234", pin: "1 2 3-4 5 6" })!.pin, "123456");
assert.equal(parseToolInput({ call_key: "callkey1234", pin: 123456 })!.pin, "123456");
assert.equal(parseToolInput({ call_key: "callkey1234", pin: "1", language: "xx" })!.language, null);
assert.ok(sameNumber("+91 90000 00099", "919000000099")); assert.ok(sameNumber("9000000099", "919000000099")); assert.ok(!sameNumber("9000000098", "919000000099"));

// success: only path that returns the script; event trail recorded
{
  const w = world(); const r = await releaseScript(w.deps, input("123456"));
  assert.deepEqual(r, { status: "ok", language: "hi", script: SCRIPT });
  assert.deepEqual(w.types(), ["code_ok", "script_released"]);
  assert.ok(w.events.every((e) => e.callSid === "exec-1" && e.callerHash && e.callerHash !== "919000000099"));
  assert.ok(!JSON.stringify(w.events).includes("123456"), "plaintext PIN never in events");
  assert.equal((await releaseScript(w.deps, input("123456", { language: "mr" }))).status, "ok");
  assert.equal((await releaseScript(w.deps, input("123456", { caller_number: "+91 90000 00099" }))).status, "ok");
}
// wrong / malformed code: denied, no script, failure event
for (const pin of ["654321", "12345", "abcdef", ""]) {
  const w = world(); const r = await releaseScript(w.deps, input(pin));
  assert.equal(r.status, "denied"); assert.ok(!leaks(r)); assert.ok(w.types().includes("code_not_found") && !w.types().includes("script_released"));
}
// expired / revoked / superseded
{
  let w = world({ codes: { "123456": { expiresAt: new Date(NOW.getTime() - 1) } } }); let r = await releaseScript(w.deps, input("123456"));
  assert.deepEqual([r.status, (r as { reason: string }).reason], ["denied", "expired"]); assert.ok(!leaks(r)); assert.deepEqual(w.types(), ["code_expired"]);
  w = world({ codes: { "123456": { revokedAt: new Date(NOW.getTime() - 5) } } }); r = await releaseScript(w.deps, input("123456"));
  assert.equal((r as { reason: string }).reason, "revoked"); assert.ok(!leaks(r)); assert.deepEqual(w.types(), ["code_revoked"]);
  w = world({ codes: { "123456": { current: false } } }); r = await releaseScript(w.deps, input("123456"));
  assert.equal((r as { reason: string }).reason, "revoked"); assert.ok(!leaks(r));
}
// valid code of ANOTHER patient's prescription is not accepted for this call
{ const w = world({ codes: { "123456": { prescriptionId: "rx-other" } } }); const r = await releaseScript(w.deps, input("123456")); assert.equal(r.status, "denied"); assert.ok(!leaks(r)); }
// per-code lockout (5), then even the right... (lock is per code hash)
{
  const w = world();
  for (let i = 0; i < CODE_FAIL_LIMIT; i++) w.events.push({ callSid: `other-${i}`, type: "code_not_found", codeHash: hash("123456"), callerHash: `c${i}` });
  const r = await releaseScript(w.deps, input("123456")); assert.equal((r as { reason: string }).reason, "locked"); assert.ok(!leaks(r)); assert.ok(w.types().includes("code_locked"));
}
// per-caller lockout (10/h): the caller hash derives from the number WE dialled
{
  const w = world(); const r0 = await releaseScript(w.deps, input("000000")); void r0;
  const callerHash = w.events[0].callerHash!; w.events.length = 0;
  for (let i = 0; i < CALLER_FAIL_LIMIT; i++) w.events.push({ callSid: `o${i}`, type: "code_not_found", codeHash: `h${i}`, callerHash });
  const r = await releaseScript(w.deps, input("123456")); assert.equal((r as { reason: string }).reason, "locked"); assert.ok(!leaks(r)); assert.ok(w.types().includes("caller_locked"));
}
// per-call try limit: MAX_TRIES wrong attempts lock this call even for the right PIN
{
  const w = world();
  for (let i = 0; i < MAX_TRIES; i++) assert.equal((await releaseScript(w.deps, input(`11111${i}`))).status, "denied");
  const r = await releaseScript(w.deps, input("123456")); assert.equal((r as { reason: string }).reason, "locked"); assert.ok(!leaks(r));
}
// call binding: unknown key, finished call, stale call, mismatching caller number
{
  const w = world();
  assert.equal(((await releaseScript(w.deps, parseToolInput({ call_key: "nosuchkey123", pin: "123456" })!)) as { reason: string }).reason, "unknown_call");
  for (const o of [{ stage: "done" }, { stage: "failed" }, { ageMs: 2 * 3600_000 }]) { const r = await releaseScript(world(o).deps, input("123456")); assert.equal((r as { reason: string }).reason, "call_not_active"); assert.ok(!leaks(r)); }
  const m = world(); const r = await releaseScript(m.deps, input("123456", { caller_number: "+91 98765 43210" })); assert.equal((r as { reason: string }).reason, "caller_mismatch"); assert.ok(!leaks(r)); assert.deepEqual(m.types(), ["caller_mismatch"]);
}
// shared verification: the dialled number must belong to the patient or a consented caregiver (whn)
{
  const w = world({ patientPhone: "9111111111" }); const r = await releaseScript(w.deps, input("123456"));
  assert.deepEqual([r.status, (r as { reason: string }).reason], ["denied", "caller_mismatch"]); assert.ok(!leaks(r)); assert.ok(w.types().includes("unknown_sender") && !w.types().includes("script_released"));
  const ok = world({ patientPhone: "9111111111", caregivers: [{ id: "c1", number: "+91 90000 00099", consent: true }] }); assert.equal((await releaseScript(ok.deps, input("123456"))).status, "ok");
  const noc = world({ patientPhone: "9111111111", caregivers: [{ id: "c1", number: "9000000099", consent: false }] }); assert.equal((await releaseScript(noc.deps, input("123456"))).status, "denied");
}
// no script for the language: code_ok recorded but nothing released
{ const w = world(); w.deps.getScript = async () => null; const r = await releaseScript(w.deps, input("123456")); assert.equal((r as { reason: string }).reason, "no_script"); assert.ok(!w.types().includes("script_released")); }
// every denial message is health-free
for (const m of Object.values(DENY_MESSAGE)) assert.ok(!/paracetamol|mg\b|tablet|dose|medicine/i.test(m), m);
console.log("bolna-tool-check: all assertions passed");
}
main().catch((e) => { console.error(e); process.exit(1); });
