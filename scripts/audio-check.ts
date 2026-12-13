/** parchi-ai-9tu: auto-generated approved audio on confirmation, on-request versioned clips pinned to the script hash. Offline: fakes only. */
import assert from "node:assert/strict";
import { LANGUAGE_CODES, isLanguage, type Language } from "../lib/languages";
import { autoAudioLanguages, runAutoAudio } from "../lib/voice/autoAudio";
import { DuplicateClipVersion, ensureClip, nextAudioVersion, pickCachedClip, scriptHash, type ClipMeta, type ClipStore } from "../lib/voice/clipCache";

async function main() {
  // Kannada stays gated off; only enabled languages are ever planned.
  assert.ok(!isLanguage("kn")); assert.deepEqual([...LANGUAGE_CODES].sort(), ["en", "hi", "mr"]);
  assert.deepEqual(autoAudioLanguages("hi"), ["hi", "en"]);
  assert.deepEqual(autoAudioLanguages("mr"), ["mr", "hi"]);
  assert.deepEqual(autoAudioLanguages("en"), ["en", "hi"]);
  assert.deepEqual(autoAudioLanguages("kn"), ["hi", "en"], "a disabled language is never planned: falls back to the default");
  for (const l of LANGUAGE_CODES) { const p = autoAudioLanguages(l); assert.equal(p.length, 2); assert.equal(p[0], l); assert.notEqual(p[0], p[1]); assert.ok(p.every(isLanguage)); }
  assert.deepEqual(autoAudioLanguages("hi", ["hi"]), ["hi"], "no second language available: only the patient language");

  // runner: one language failing or unconfigured never blocks the other, and it never throws
  {
    const called: Language[] = [];
    const out = await runAutoAudio({ ready: (l) => l !== "en", ensure: async (l) => { called.push(l); return { audioVersion: 1, cached: false }; } }, ["hi", "en"]);
    assert.deepEqual(out.map((o) => [o.language, o.status]), [["hi", "generated"], ["en", "skipped_not_ready"]]); assert.deepEqual(called, ["hi"]);
    const out2 = await runAutoAudio({ ready: () => true, ensure: async (l) => { if (l === "hi") throw Object.assign(new Error("boom"), { code: "provider_error" }); return { audioVersion: 2, cached: true }; } }, ["hi", "mr"]);
    assert.deepEqual(out2.map((o) => [o.language, o.status]), [["hi", "failed"], ["mr", "cached"]]); assert.equal(out2[0].error, "provider_error");
    assert.ok(!JSON.stringify(out2).includes("boom"), "provider error text is not surfaced");
  }

  // cache / versioning / hash pin
  const SPEECH = "पहली दवा: पैरासिटामोल पाँच सौ मिलीग्राम।";
  assert.equal(scriptHash(SPEECH), scriptHash(SPEECH)); assert.notEqual(scriptHash(SPEECH), scriptHash(SPEECH + " "));
  assert.equal(nextAudioVersion([]), 1); assert.equal(nextAudioVersion([{ audioVersion: 3, scriptSha256: "x" }]), 4);
  const metas: ClipMeta[] = [{ audioVersion: 1, scriptSha256: "a" }, { audioVersion: 2, scriptSha256: "b" }, { audioVersion: 3, scriptSha256: "a" }];
  assert.equal(pickCachedClip(metas, "a")?.audioVersion, 3); assert.equal(pickCachedClip(metas, "zzz"), null);

  const rows: { revisionId: string; language: Language; audioVersion: number; scriptSha256: string; data: Buffer }[] = [];
  let synthCalls = 0;
  const store: ClipStore = { list: async (r, l) => rows.filter((x) => x.revisionId === r && x.language === l), insert: async (row) => { rows.push(row); } };
  const synth = async () => { synthCalls++; return Buffer.from("mp3-" + synthCalls); };

  const a = await ensureClip(store, synth, { revisionId: "rev1", language: "hi", text: SPEECH });
  assert.deepEqual([a.audioVersion, a.cached, synthCalls], [1, false, 1]); assert.equal(rows[0].scriptSha256, scriptHash(SPEECH));
  const b = await ensureClip(store, synth, { revisionId: "rev1", language: "hi", text: SPEECH });
  assert.deepEqual([b.audioVersion, b.cached, synthCalls], [1, true, 1], "same script text: cached, no second synthesis");
  const c = await ensureClip(store, synth, { revisionId: "rev1", language: "mr", text: "मराठी मजकूर" });
  assert.deepEqual([c.audioVersion, c.cached, synthCalls], [1, false, 2], "another language on request: its own versioned clip");
  const d = await ensureClip(store, synth, { revisionId: "rev1", language: "hi", text: SPEECH + " नया" });
  assert.deepEqual([d.audioVersion, d.cached], [2, false], "changed script text: a NEW version, never an overwrite");
  assert.equal(rows.filter((r) => r.language === "hi").length, 2); assert.equal(rows.find((r) => r.audioVersion === 1 && r.language === "hi")!.scriptSha256, scriptHash(SPEECH), "v1 is untouched");
  const e = await ensureClip(store, synth, { revisionId: "rev2", language: "hi", text: SPEECH });
  assert.equal(e.audioVersion, 1, "a new revision starts at version 1 for itself");

  // two requests racing on the same version: the loser retries, never overwrites, never throws
  {
    const rr: typeof rows = []; let first = true;
    const racy: ClipStore = {
      list: async (r, l) => rr.filter((x) => x.revisionId === r && x.language === l),
      insert: async (row) => { if (first) { first = false; rr.push({ ...row, scriptSha256: "someone-else" }); throw new DuplicateClipVersion(); } rr.push(row); },
    };
    const r = await ensureClip(racy, synth, { revisionId: "rev9", language: "en", text: "hello" });
    assert.deepEqual([r.audioVersion, r.cached], [2, false]); assert.equal(rr.length, 2);
  }
  // other store errors propagate
  await assert.rejects(ensureClip({ list: async () => [], insert: async () => { throw new Error("db down"); } }, synth, { revisionId: "r", language: "hi", text: "x" }), /db down/);

  console.log("audio-check: all assertions passed");
}
main().catch((e) => { console.error(e); process.exit(1); });
