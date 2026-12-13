import assert from "node:assert/strict";
import { audioTokenSecret, signAudioToken, verifyAudioToken } from "../lib/audioToken";

const secret = audioTokenSecret({ PARCHI_SESSION_SECRET: "s3cret" })!;
const claims = { rev: "rev-1", lang: "hi" as const, av: 2 };
const now = 1_000_000_000_000;
const t = signAudioToken(claims, secret, { now });

assert.deepEqual({ ...verifyAudioToken(t, secret, now)!, exp: 0 }, { ...claims, exp: 0 });
assert.equal(verifyAudioToken(t, secret, now + 14 * 60_000)?.rev, "rev-1");
assert.equal(verifyAudioToken(t, secret, now + 16 * 60_000), null, "expired");
assert.equal(verifyAudioToken(t, "other", now), null, "wrong secret");
const [b, s] = t.split(".");
const forged = Buffer.from(JSON.stringify({ rev: "rev-2", lang: "hi", av: 2, exp: 9e9 })).toString("base64url");
assert.equal(verifyAudioToken(`${forged}.${s}`, secret, now), null, "tampered payload");
assert.equal(verifyAudioToken(`${b}.${s.slice(0, -2)}AA`, secret, now), null, "tampered sig");
for (const junk of ["", "a", "a.b.c", ".", "x.y"]) assert.equal(verifyAudioToken(junk, secret, now), null);
assert.equal(verifyAudioToken(signAudioToken(claims, secret, { now, ttlS: 99999 }), secret, now + 61 * 60_000), null, "ttl capped");
assert.notEqual(signAudioToken(claims, secret, { now }), signAudioToken({ ...claims, av: 3 }, secret, { now }));
assert.equal(audioTokenSecret({}), null);
assert.notEqual(audioTokenSecret({ PARCHI_SESSION_SECRET: "x" }), "x");
console.log("audio-token-check ok");
