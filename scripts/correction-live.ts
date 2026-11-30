/** Live Gemini correction check against a running Parchi server (synthetic data). npx tsx scripts/correction-live.ts [baseUrl] */
import { correctionContext, resolveAiCorrection } from "../lib/ai/correctionAi";
import { parseTranscript } from "../lib/parser";
import { SAMPLE_TRANSCRIPT } from "../lib/types";

const base = process.argv[2] ?? "http://localhost:3100";
const draft = parseTranscript(SAMPLE_TRANSCRIPT).draft;
draft.medicines.forEach((m) => (m.dose = "1 tablet"));
const CASES: [string, string][] = [
  ["Frequency, Devanagari", "दिन में paracetamol 650 एक ही बार"],
  ["Duration, Hinglish", "Azithromycin teen din nahi, paanch din"],
  ["Ambiguous medicine", "dawai paanch din aur chalani hai"],
  ["Medicine not in draft", "Amoxicillin saat din"],
  ["Food timing, Devanagari", "अज़िथ्रोमाइसिन खाने के बाद लेनी है"],
  ["Follow-up, Marathi", "सात दिवसांनी पुन्हा दाखवा"],
];
async function main() {
  for (const [label, said] of CASES) {
    const t0 = Date.now();
    const res = await fetch(`${base}/api/correct`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ correction: said, draft: correctionContext(draft) }) });
    const j = await res.json();
    console.log(`\n=== ${label}: "${said}"  HTTP ${res.status}  ${Date.now() - t0} ms  ${j.model ?? ""}`);
    if (!res.ok) { console.log("  ERROR", j.code, j.error); continue; }
    console.log("  gemini:", JSON.stringify(j.correction));
    const r = resolveAiCorrection(j.correction, draft, said, j.model);
    if (r.ok) {
      const name = r.medId ? draft.medicines.find((m) => m.id === r.medId)?.name : "(follow-up)";
      console.log(`  PREVIEW: ${name} · ${r.fieldLabel}: ${r.before} -> ${r.after}`);
      // Unrelated-field check: apply to a copy and diff every field.
      const before = JSON.stringify(draft);
      const copy = structuredClone(draft);
      if (r.field === "follow_up_days") copy.follow_up_days = r.value as number;
      else (copy.medicines.find((m) => m.id === r.medId) as unknown as Record<string, unknown>)[r.field] = r.value;
      const diffs: string[] = [];
      copy.medicines.forEach((m, i) => (["name", "strength", "dose", "frequency", "timing", "duration_days"] as const).forEach((f) => { if (m[f] !== draft.medicines[i][f]) diffs.push(`${m.name}.${f}`); }));
      if (copy.follow_up_days !== draft.follow_up_days) diffs.push("follow_up_days");
      if (copy.diagnosis !== draft.diagnosis || JSON.stringify(copy.advice) !== JSON.stringify(draft.advice)) diffs.push("diagnosis/advice");
      console.log(`  fields changed: ${diffs.join(", ")} ${diffs.length === 1 ? "(exactly one ✓)" : "(UNEXPECTED)"}; original untouched: ${JSON.stringify(draft) === before}`);
    } else console.log(`  ${r.clarify ? "CLARIFY" : "REJECTED"}: ${r.error}`);
  }
}
main();
