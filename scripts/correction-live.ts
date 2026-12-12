/**
 * Live Gemini edit-operation check against a running Parchi server (synthetic data).
 *   npx tsx scripts/correction-live.ts [baseUrl] [cookieHeader]
 * The doctor gate (proxy.ts) needs a session cookie when a passcode is configured.
 */
import { correctionContext } from "../lib/ai/correctionAi";
import { resolveAiOperations } from "../lib/ai/editOpsAi";
import { applyEditOperations } from "../lib/edits/operations";
import { parseTranscript } from "../lib/parser";
import { SAMPLE_TRANSCRIPT } from "../lib/types";

const base = process.argv[2] ?? "http://localhost:3100";
const cookie = process.argv[3] ?? process.env.PARCHI_LIVE_COOKIE ?? "";
const draft = parseTranscript(SAMPLE_TRANSCRIPT).draft;
draft.medicines.forEach((m) => (m.dose = "1 tablet"));
const CASES: [string, string][] = [
  ["Frequency, Devanagari", "दिन में paracetamol 650 एक ही बार"],
  ["Duration, Hinglish", "Azithromycin teen din nahi, paanch din"],
  ["Ambiguous medicine", "dawai paanch din aur chalani hai"],
  ["Medicine not in draft", "Amoxicillin saat din"],
  ["Food timing, Devanagari", "अज़िथ्रोमाइसिन खाने के बाद लेनी है"],
  ["Follow-up, Marathi", "सात दिवसांनी पुन्हा दाखवा"],
  ["Two edits, Hinglish", "Paracetamol teen din kar do aur Azithromycin hata do"],
  ["Add, Devanagari", "एक और दवा जोड़ दो, पैंटोप्राज़ोल 40 mg सुबह खाली पेट, पाँच दिन"],
  ["Remove, Devanagari", "अज़िथ्रोमाइसिन हटा दो"],
];
async function main() {
  console.log("draft:", draft.medicines.map((m) => `${m.name} ${m.strength ?? ""}`).join(" | "));
  for (const [label, said] of CASES) {
    const t0 = Date.now();
    const res = await fetch(`${base}/api/correct`, { method: "POST", headers: { "content-type": "application/json", ...(cookie && { cookie }) }, body: JSON.stringify({ correction: said, draft: correctionContext(draft) }) });
    const j = await res.json();
    console.log(`\n=== ${label}: "${said}"  HTTP ${res.status}  ${Date.now() - t0} ms  ${j.model ?? ""}`);
    if (!res.ok) { console.log("  ERROR", j.code, j.error); continue; }
    console.log("  gemini:", JSON.stringify(j.operations));
    const r = resolveAiOperations({ operations: j.operations }, draft, said, j.model);
    if (r.error) { console.log("  REJECTED:", r.error); continue; }
    const before = JSON.stringify(draft);
    const applied = applyEditOperations(draft, r.ops.filter((o) => !o.requiresClarification));
    for (const o of r.ops) {
      if (o.requiresClarification) console.log(`  CLARIFY: ${o.clarificationQuestion}`);
      else if (o.operation === "ADD_MEDICINE") console.log(`  ADD: ${JSON.stringify(o.proposedMedicine)}`);
      else if (o.operation === "REMOVE_MEDICINE") console.log(`  REMOVE: ${o.targetName}`);
      else console.log(`  UPDATE ${o.targetName ?? "(follow-up)"}: ${o.fieldChanges.map((f) => `${f.label} ${f.before} -> ${f.after}`).join("; ")}`);
    }
    console.log(`  lines ${draft.medicines.length} -> ${applied.draft.medicines.length}; rejected ${applied.rejected.length}; original untouched: ${JSON.stringify(draft) === before}`);
  }
}
main();
