import assert from "node:assert/strict";
import { CALLER_FAIL_LIMIT, CODE_FAIL_LIMIT, T, codePromptTwiml, codeStatus, endTwiml, hashCaller, isLocked, parseCode, patientConfirmTwiml, playTwiml, putPatientOnTwiml, signGrant, verifyGrant } from "../lib/inbound/flow";

const now = new Date("2026-01-01T00:00:00Z");
// code status
assert.equal(codeStatus(null), "not_found");
assert.equal(codeStatus({ expiresAt: new Date(now.getTime() + 1000), revokedAt: null }, now), "ok");
assert.equal(codeStatus({ expiresAt: null, revokedAt: null }, now), "ok");
assert.equal(codeStatus({ expiresAt: new Date(now.getTime() - 1), revokedAt: null }, now), "expired");
assert.equal(codeStatus({ expiresAt: new Date(now.getTime() + 1000), revokedAt: now }, now), "revoked");
assert.equal(codeStatus({ expiresAt: new Date(now.getTime() - 1), revokedAt: now }, now), "revoked");

// digits
assert.equal(parseCode("123456"), "123456");
for (const bad of ["12345", "1234567", "12a456", "", null, undefined, "123 56"]) assert.equal(parseCode(bad as string), null);

// lockout
assert.equal(isLocked(CODE_FAIL_LIMIT - 1, 0), false);
assert.equal(isLocked(CODE_FAIL_LIMIT, 0), true);
assert.equal(isLocked(0, CALLER_FAIL_LIMIT), true);

// grant
const secret = "s", t0 = 1_000_000_000_000;
const g = signGrant({ h: "abc", sid: "CA1" }, secret, t0);
assert.equal(verifyGrant(g, secret, "CA1", t0)?.h, "abc");
assert.equal(verifyGrant(g, secret, "CA2", t0), null, "bound to call");
assert.equal(verifyGrant(g, "x", "CA1", t0), null, "wrong secret");
assert.equal(verifyGrant(g, secret, "CA1", t0 + 21 * 60_000), null, "expired");
const [b, s] = g.split(".");
const forged = Buffer.from(JSON.stringify({ h: "zzz", sid: "CA1", exp: 9e9 })).toString("base64url");
assert.equal(verifyGrant(`${forged}.${s}`, secret, "CA1", t0), null, "tampered");
for (const j of [null, "", "a", "a.b.c"]) assert.equal(verifyGrant(j, secret, "CA1", t0), null);
void b;
assert.notEqual(hashCaller("+911", "k"), hashCaller("+912", "k"));
assert.ok(!hashCaller("+911", "k").includes("911"));

// failure-path TwiML: fixed phrases only, no URLs to audio, no digits, no health words
const failures = [
  ...(["hi", "mr", "both"] as const).flatMap((l) => (["tooMany", "expired", "revoked", "locked", "unavailable"] as const).map((k) => endTwiml(k, l))),
  codePromptTwiml("https://x/api/inbound/voice?step=code", true), patientConfirmTwiml("https://x/w"), putPatientOnTwiml("https://x/w"),
];
for (const x of failures) {
  assert.ok(!/<Play>/.test(x), "no audio on failure path");
  assert.ok(!/(\bmg\b|\bml\b|tablet|टैबलेट|गोली|दवा|दवाई|औषध|गोळी|मधुमेह|बुखार|ताप|diabet|fever|dose|medicine)/i.test(x), "no health text");
}
for (const k of ["tooMany", "expired", "revoked", "locked", "unavailable"] as const) for (const l of ["hi", "mr"] as const) assert.ok(endTwiml(k, l).includes("<Hangup/>"));
// the only place <Play> appears is the success path
const ok = playTwiml("https://x/api/audio/tok", "https://x/m", "hi");
assert.equal((ok.match(/<Play>/g) ?? []).length, 1);
assert.ok(ok.includes("<Gather") && T.postMenu.hi.includes("1") && !T.postMenu.hi.includes("3"), "menu is replay/help only: no language change");
assert.ok(patientConfirmTwiml("https://x/w").includes("hi-IN") && patientConfirmTwiml("https://x/w").includes("mr-IN"), "patient question is bilingual");
// XML escaping of the menu action URL
assert.ok(playTwiml("https://x/p?a=1&b=2", "https://x/m?x=1&y=2", "mr").includes("a=1&amp;b=2"));
console.log("inbound-check: ok");
