/** Live Gemini edit-operations check against a running Parchi server (synthetic data). npx tsx scripts/correction-live.ts [baseUrl]
 *  Needs the server to have GEMINI_API_KEY configured; this script itself never reads or prints any key. */
import { correctionContext } from "../lib/ai/correctionAi";
import { resolveAiOperations } from "../lib/edit/aiOperations";
import { applyEditOperations } from "../lib/edit/operations";
import { parseTranscript } from "../lib/parser";
import { SAMPLE_TRANSCRIPT } from "../lib/types";

const base = process.argv[2] ?? "http://localhost:3100";
const draft = parseTranscript(SAMPLE_TRANSCRIPT).draft;
draft.medicines.forEach((m) => (m.dose = "1 tablet"));
const CASES: [string, string][] = [
  ["Frequency, Devanagari", "दिन में paracetamol 650 एक ही बार"],
  ["Duration, Hinglish", "Azithromycin teen din nahi, paanch din"],
  ["Multi-operation", "Paracetamol teen baar kar do aur Amoxicillin 500 mg add karo"],
  ["Multi-field, one medicine", "Azithromycin ek goli, din mein do baar, saat din"],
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
    console.log("  gemini:", JSON.stringify(j.operations));
    for (const e of resolveAiOperations(j.operations, draft, said, j.model)) {
      if (e.status !== "ready" || !e.operation) { console.log(`  REJECTED/CLARIFY (${e.kind}): ${e.error}`); continue; }
      const r = applyEditOperations(draft, [e.operation], { preview: true });
      console.log(`  PREVIEW ${e.operation.operation}: ${r.previews[0].medName} ${r.previews[0].diffs.map((d) => `${d.label}: ${d.before} -> ${d.after}`).join("; ")} [evidence: "${e.evidence}"]`);
    }
  }
}
main();
