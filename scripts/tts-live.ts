/** Live TTS check: generates real Hindi + Marathi MP3s for a synthetic confirmed prescription. npx tsx scripts/tts-live.ts [baseUrl] [outDir] */
import { writeFileSync } from "node:fs";
import { parseTranscript, toSchemaDraft } from "../lib/parser";
import { SAMPLE_TRANSCRIPT } from "../lib/types";
import { fingerprint } from "../lib/validate";

const base = process.argv[2] ?? "http://localhost:3100";
const out = process.argv[3] ?? ".";
const d = parseTranscript(SAMPLE_TRANSCRIPT).draft;
d.medicines.forEach((m) => (m.dose = "1 tablet"));
const fp = fingerprint(d);
const body = (o: object = {}) => JSON.stringify({ prescriptionId: "rx-live-test", fingerprint: fp, language: "hi", patientFirstName: "Asha", draft: toSchemaDraft(d), ...o });
const post = (b: string) => fetch(`${base}/api/voice/synthesize`, { method: "POST", headers: { "content-type": "application/json" }, body: b });

async function main() {
  for (const lang of ["hi", "mr"]) {
    const t0 = Date.now();
    const r = await post(body({ language: lang }));
    const ms = Date.now() - t0;
    if (!r.ok) { console.log(`${lang}: HTTP ${r.status} ${ms}ms`, await r.text()); continue; }
    const buf = Buffer.from(await r.arrayBuffer());
    const f = `${out}/parchi-tts-${lang}.mp3`; writeFileSync(f, buf);
    console.log(`${lang}: HTTP 200 round-trip ${ms}ms elevenlabs ${r.headers.get("x-parchi-tts-latency-ms")}ms ${r.headers.get("content-type")} ${buf.length} bytes model=${r.headers.get("x-parchi-tts-model")} voice=${r.headers.get("x-parchi-tts-voice")} chars=${r.headers.get("x-parchi-tts-chars")} -> ${f}`);
  }
  const edited = structuredClone(d); edited.medicines[1].duration_days = 7;
  const r1 = await post(JSON.stringify({ ...JSON.parse(body()), draft: toSchemaDraft(edited) }));
  console.log("edited-after-confirmation:", r1.status, (await r1.json()).code);
  const r2 = await post(body({ fingerprint: "deadbeef" }));
  console.log("wrong/unconfirmed fingerprint:", r2.status, (await r2.json()).code);
  const r3 = await post(body({ language: "ta" }));
  console.log("unsupported language (ta):", r3.status, (await r3.json()).code);
  const inc = structuredClone(d); inc.medicines[0].dose = null;
  const r4 = await post(JSON.stringify({ ...JSON.parse(body()), fingerprint: fingerprint(inc), draft: toSchemaDraft(inc) }));
  console.log("incomplete confirmed fields:", r4.status, (await r4.json()).code);
}
main();
