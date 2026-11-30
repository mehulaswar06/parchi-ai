/**
 * Live Gemini extraction check against a running Parchi server (synthetic transcripts only).
 *   npx tsx scripts/gemini-live.ts [baseUrl]
 */
import { fromExtraction } from "../lib/ai/extraction";
import { blockers, validateDraft } from "../lib/validate";

const base = process.argv[2] ?? "http://localhost:3100";
const CASES: Record<string, string> = {
  A: "बुखार है तीन दिन से पैरासिटामोल 650 दिन में तीन बार",
  B: "बुखार तीन दिन से, throat infection. Paracetamol 650 दिन में तीन बार खाने के बाद पांच दिन. Azithromycin 500 एक बार रोज तीन दिन. गरम पानी से gargle. पांच दिन बाद दिखाना.",
  C: "Patient ko do din se khansi hai.",
  D: "Zentrocil 250 mg ek goli din mein do baar, saat din.",
};

async function main() {
for (const [id, transcript] of Object.entries(CASES)) {
  const t0 = Date.now();
  const res = await fetch(`${base}/api/extract`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ transcript }) });
  const j = await res.json();
  const rtt = Date.now() - t0;
  console.log(`\n=== TEST ${id}  HTTP ${res.status}  round-trip ${rtt} ms  gemini ${j.latencyMs ?? "-"} ms  model ${j.model ?? "-"}${j.compat ? " (compat mode)" : ""}`);
  if (!res.ok) { console.log("  ERROR:", j.code, "-", j.error); continue; }
  const r = fromExtraction(j.extraction, transcript, j.model);
  console.log("  diagnosis:", r.draft.diagnosis);
  for (const m of r.draft.medicines)
    console.log(`  med: ${m.name} | strength ${m.strength} | dose ${m.dose} | ${m.frequency} | timing ${m.timing} | ${m.duration_days} d | catalog ${m.catalogId ?? "NOT IN CATALOG"}${m.clarify.length ? ` | uncertain: ${m.clarify.map((c) => c.field).join(",")}` : ""}`);
  console.log("  advice:", JSON.stringify(r.draft.advice), "| follow-up:", r.draft.follow_up_days, "| unplaced:", JSON.stringify(r.unplaced));
  console.log("  blockers:", blockers(validateDraft({ ...r, acknowledged: [], parser: "ai" })).map((b) => b.message).join(" || ") || "none");
}
}
main();
