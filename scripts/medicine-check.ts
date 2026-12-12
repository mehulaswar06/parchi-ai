/**
 * Round 3 · Step 2 — medicine registry, matching, dose extraction and quantity calculation.
 * Fully offline and deterministic:  npm run test:medicine
 */
import assert from "node:assert/strict";

// Prove the registry/matcher never touch the network.
(globalThis as { fetch?: unknown }).fetch = () => { throw new Error("network access is not allowed in medicine checks"); };

import { matchMedicine } from "../lib/medicines/match";
import { BRANDS, INGREDIENTS, MEDICINES, REGISTRY_STATS } from "../lib/medicines/registry";
import { confirmCandidate, refreshMatch, rejectCandidate, viewMatch } from "../lib/medicines/draftMatch";
import { calculateQuantity, fmtFrac, parseSchedule } from "../lib/medicines/quantity";
import { parseTranscript } from "../lib/parser";
import { parseCorrection } from "../lib/correction";
import { blockers, validateDraft, fingerprint } from "../lib/validate";
import { fromExtraction } from "../lib/ai/extraction";
import { planConfirm, planDraftPatch } from "../lib/data/approval";
import { buildPatientScript } from "../lib/script";
import type { DraftMedicine, Prescription } from "../lib/types";
import { FREQUENCIES } from "../lib/vocab";

const F = (code: string) => FREQUENCIES.find((f) => f.code === code)!.label;
const BD = F("BD2"), OD = F("OD"), TDS = F("TDS"), SOS = F("SOS");
let n = 0;
const ok = (label: string) => { n++; console.log(`  ok ${String(n).padStart(2)}  ${label}`); };

// ---------------------------------------------------------------- registry provenance
for (const med of MEDICINES) for (const p of med.products) assert.ok(p.source.kind === "jan_aushadhi" && /^Drug Code \d+$/.test(p.source.identifier) && p.source.url.startsWith("https://janaushadhi.gov.in/"), p.id);
for (const b of BRANDS) assert.ok(["manufacturer_document", "regulator_document"].includes(b.source.kind) && b.source.url.startsWith("https://"), b.id);
for (const i of INGREDIENTS) if (i.rxnorm) assert.match(i.rxnorm.rxcui, /^\d+$/);
assert.ok(!BRANDS.some((b) => /azithral|glycomet|pantocid|stamlo|amlong|novamox|clavam/i.test(b.name)), "retailer-only brands are not mapped");
console.log(`REGISTRY: ${REGISTRY_STATS.medicines} medicines · ${REGISTRY_STATS.janAushadhiProducts} Jan Aushadhi products · ${REGISTRY_STATS.verifiedBrands} verified brands · ${REGISTRY_STATS.ingredients} ingredients (${REGISTRY_STATS.ingredientsWithRxNorm} with RxNorm)`);

// ================================================================ MEDICINE MATCHING
// 1. Exact generic name (incl. synonym and exact combination)
{
  const r = matchMedicine("Paracetamol");
  assert.equal(r.status, "matched"); assert.equal(r.candidates[0].kind, "exact_generic"); assert.equal(r.candidates[0].medicineId, "paracetamol");
  assert.equal(matchMedicine("acetaminophen").candidates[0].medicineId, "paracetamol");
  assert.equal(matchMedicine("  PARACETAMOL. ").status, "matched", "case/space/punctuation normalised");
  assert.equal(matchMedicine("Amoxicillin and Clavulanic acid").candidates[0].medicineId, "amoxicillin+clavulanic-acid");
  ok("exact generic name (+ synonym, normalisation, exact combination)");
}
// 2. Verified brand alias
{
  const r = matchMedicine("Dolo 650");
  assert.equal(r.status, "matched"); assert.equal(r.candidates[0].kind, "verified_brand"); assert.equal(r.candidates[0].brandId, "dolo-650");
  assert.equal(r.candidates[0].ingredients, "Paracetamol"); assert.equal(r.candidates[0].strength, "650 mg"); assert.match(r.candidates[0].sources[0].url, /microlabsltd\.com/);
  assert.equal(matchMedicine("Pan 40").candidates[0].medicineId, "pantoprazole");
  ok("verified brand alias with manufacturer source");
}
// 3. Common pronunciation / transcription variation -> suggestion only, never auto-selected
{
  for (const spoken of ["Paracitamol", "पैरासिटामोल", "Azithromycn", "Cetrizine"]) {
    const r = matchMedicine(spoken);
    assert.notEqual(r.status, "matched", spoken); assert.ok(r.candidates.length >= 1, spoken);
  }
  assert.equal(matchMedicine("Paracitamol").candidates[0].kind, "spoken_variant");
  assert.equal(matchMedicine("Azithromycn").candidates[0].kind, "approximate");
  const m = parseTranscript("Paracitamol 650 mg ek goli din mein do baar, do din tak.").draft.medicines[0];
  assert.equal(m.name, "Paracitamol", "spoken name preserved"); assert.equal(m.catalogId, null, "not silently selected");
  assert.ok(blockers(validateDraft({ draft: { diagnosis: "x", medicines: [m], advice: [], follow_up_days: 3 }, unplaced: [], acknowledged: [], parser: "deterministic" })).some((i) => i.key.endsWith("-unrecognised")));
  ok("pronunciation variants are suggestions only (needs doctor review)");
}
// 4. Ambiguous candidate (brand family with different compositions)
{
  const r = matchMedicine("Crocin");
  assert.equal(r.status, "ambiguous"); assert.ok(r.candidates.some((c) => c.medicineId === "paracetamol+caffeine") && r.candidates.some((c) => c.medicineId === "paracetamol"));
  assert.equal(matchMedicine("Calpol").status, "ambiguous");
  assert.match(matchMedicine("Okacet").message, /Okacet Cold/);
  ok("ambiguous brand family is never resolved silently");
}
// 5. Unknown medicine
{
  const r = matchMedicine("Xylomax");
  assert.equal(r.status, "unknown"); assert.equal(r.candidates.length, 0);
  const m = parseTranscript("Xylomax 200 mg ek goli roz, paanch din.").draft.medicines[0];
  assert.equal(m.name, "Xylomax"); assert.equal(m.catalogId, null); assert.equal(m.strength, "200 mg");
  ok("unknown medicine kept exactly as dictated, unverified");
}
// 6. Strength mismatch
{
  const conflict = matchMedicine("Dolo 650", "500 mg");
  assert.equal(conflict.status, "needs_review"); assert.equal(conflict.strength.status, "conflict");
  assert.equal(matchMedicine("Paracetamol", "750 mg").strength.status, "not_in_catalogue");
  assert.equal(matchMedicine("Paracetamol", "650 mg").strength.status, "consistent");
  const line = refreshMatch({ id: "a1", name: "Dolo 650", strength: "500 mg", dose: "1 tablet", frequency: BD, timing: null, duration_days: 2, catalogId: null, nameVerified: false, spoken: "Dolo 650 500 mg", clarify: [], notes: [] } as DraftMedicine);
  const iss = validateDraft({ draft: { diagnosis: "x", medicines: [confirmCandidate(line, "brand:dolo-650")], advice: [], follow_up_days: 3 }, unplaced: [], acknowledged: [], parser: "deterministic" });
  assert.ok(iss.some((i) => i.key.endsWith("-strength-conflict") && i.level === "blocker"));
  ok("strength mismatch: brand conflict blocks, unlisted generic strength warns");
}
// 7. Combination medicine
{
  const r = matchMedicine("Combiflam", "400/325 mg");
  assert.equal(r.status, "matched"); assert.equal(r.candidates[0].ingredients, "Ibuprofen + Paracetamol"); assert.equal(r.candidates[0].strength, "400 mg + 325 mg");
  assert.equal(r.strength.status, "consistent");
  assert.equal(matchMedicine("Ibuprofen + Paracetamol").candidates[0].medicineId, "ibuprofen+paracetamol");
  ok("combination medicine: both ingredients and strengths");
}
// 8. Duplicate active ingredients
{
  const d = parseTranscript("Combiflam ek goli din mein do baar, teen din. Paracetamol 650 mg ek goli din mein teen baar, teen din.");
  assert.ok(blockers(validateDraft({ ...d, acknowledged: [], parser: "deterministic" })).some((i) => i.key.startsWith("dup-paracetamol")));
  ok("duplicate active ingredient across lines (Combiflam + Paracetamol)");
}
// 9. Doctor rejects suggested match
{
  let m = parseTranscript("Paracetamol 650 mg ek goli din mein do baar, do din tak.").draft.medicines[0];
  assert.equal(m.catalogId, "paracetamol");
  m = rejectCandidate(m, viewMatch(m).effective!.key);
  assert.equal(m.catalogId, null); assert.equal(m.match?.decision, "rejected");
  assert.equal(viewMatch(m).effective, null, "rejected candidate is not re-suggested");
  const iss = blockers(validateDraft({ draft: { diagnosis: "x", medicines: [m], advice: [], follow_up_days: 3 }, unplaced: [], acknowledged: [], parser: "deterministic" }));
  assert.ok(iss.some((i) => i.message.includes("rejected")));
  const kept = { ...m, nameVerified: true };
  assert.ok(!blockers(validateDraft({ draft: { diagnosis: "x", medicines: [kept], advice: [], follow_up_days: 3 }, unplaced: [], acknowledged: [], parser: "deterministic" })).some((i) => i.field === "name"));
  ok("doctor rejection removes the catalogue reference; only explicit verify-as-spoken clears it");
}
// 10. Offline catalogue fallback
{
  assert.ok(REGISTRY_STATS.janAushadhiProducts >= 40 && REGISTRY_STATS.verifiedBrands >= 10);
  assert.equal(matchMedicine("Metformin", "500 mg").strength.status, "consistent"); // fetch() is disabled above
  ok("catalogue works offline (network disabled for this suite)");
}

// ================================================================ QUANTITY
const q = (dose: string | null, frequency: string | null, duration_days: number | null, dosageForm: string | null = null) => calculateQuantity({ dose, frequency, duration_days, dosageForm });
const total = (r: ReturnType<typeof calculateQuantity>) => (r.status === "calculated" ? r.totalLabel : `not:${r.reason}`);

{ const r = q("1 tablet", BD, 2); assert.equal(total(r), "4 tablets"); assert.equal(r.status === "calculated" && r.expression, "1 tablet × 2 times/day × 2 days = 4 tablets"); ok("1 tablet twice daily for 2 days = 4"); }
{ assert.equal(total(q("2 tablets", OD, 3)), "6 tablets"); ok("2 tablets once daily for 3 days = 6"); }
{ assert.equal(total(q("1 tablet", TDS, 7)), "21 tablets"); ok("1 tablet three times daily for 7 days = 21"); }
{ const r = q("½ tablet", BD, 4); assert.equal(total(r), "4 tablets"); assert.ok(r.status === "calculated" && r.splitReview); ok("half tablet twice daily for 4 days = 4 (split flagged)"); }
{
  const sched = parseSchedule("1-0-1 (morning–afternoon–night)");
  assert.equal(sched.kind, "slots");
  const r = q("1 tablet", "1-0-1 (morning–afternoon–night)", 5);
  assert.equal(total(r), "10 tablets"); assert.equal(r.status === "calculated" && r.expression, "(1 + 0 + 1) tablets/day [1-0-1] × 5 days = 10 tablets");
  assert.equal(total(q(null, "1-0-2 (morning–afternoon–night)", 5, "tablet")), "15 tablets", "asymmetric slots are summed");
  assert.equal(total(q("½ tablet", "1-0-1 (morning–afternoon–night)", 5)), "not:conflict", "dose disagreeing with the pattern is not guessed");
  const parsed = parseTranscript("Metformin 500 mg 1-0-1 ek goli, paanch din tak.").draft.medicines[0];
  assert.equal(parsed.frequency, "1-0-1 (morning–afternoon–night)"); assert.equal(total(calculateQuantity(parsed)), "10 tablets");
  ok("1-0-1 for 5 days, 1 tablet per scheduled dose = 10 (asymmetric summed)");
}
{ assert.equal(total(q(null, BD, 5)), "not:missing_dose"); ok("missing dose quantity = unknown"); }
{ assert.equal(total(q("1 tablet", BD, null)), "not:missing_duration"); ok("missing duration = unknown"); }
{
  assert.equal(total(q("1 tablet", SOS, 5)), "not:prn");
  assert.equal(total(q("1 tablet", "Taper: 2 tablets then 1 tablet", 5)), "not:irregular");
  assert.equal(total(q("1 tablet", "every 6 hours", 5)), "not:unknown_frequency");
  assert.equal(total(q("5 ml", TDS, 5)), "not:unsupported_unit", "no invented liquid arithmetic");
  ok("PRN / tapering / unknown frequency / liquids: no fixed total");
}
{
  const m = parseTranscript("Paracetamol 650 mg, ek tablet din mein do baar, do din tak.").draft.medicines[0];
  assert.deepEqual([m.name, m.strength, m.dose, m.frequency, m.duration_days, m.dosageForm], ["Paracetamol", "650 mg", "1 tablet", BD, 2, "tablet"]);
  assert.equal(total(calculateQuantity(m)), "4 tablets");
  const bad = parseTranscript("Paracetamol 650 tablet din mein do baar, do din tak.").draft.medicines[0];
  assert.equal(bad.dose, null); assert.ok(bad.clarify.some((c) => c.field === "dose"), "650 next to 'tablet' is flagged, never 650 tablets");
  const g = fromExtraction({ complaints: null, diagnosis: null, advice: [], follow_up_days: null, unplaced: [], ignored_background: [], detected_languages: ["hi"],
    medicines: [{ name: "Paracetamol", name_as_spoken: "Paracetamol", strength: "650 mg", strength_value: 650, strength_unit: "mg", dosage_form: "tablet", units_per_dose: 650, unit_type: "tablet", dose_pattern: null, frequency: BD, as_needed: false, timing: null, duration_value: 2, duration_unit: "days", route: null, source_text: "Paracetamol 650 mg din mein do baar, do din tak", uncertain_fields: [] }] },
    "Paracetamol 650 mg din mein do baar, do din tak", "fixture");
  assert.equal(g.draft.medicines[0].dose, null, "AI copy of strength into count is cleared");
  ok("650 mg is strength, never 650 tablets (parser and AI guard)");
}
{
  const d = parseTranscript("Bukhar teen din se. Paracetamol 650 mg ek goli din mein do baar.");
  assert.equal(d.draft.medicines[0].duration_days, null); assert.match(d.draft.diagnosis ?? "", /teen din se/i);
  const g = fromExtraction({ complaints: "Fever for 3 days", diagnosis: null, advice: [], follow_up_days: null, unplaced: [], ignored_background: [], detected_languages: ["hi"],
    medicines: [{ name: "Paracetamol", name_as_spoken: "Paracetamol", strength: "650 mg", strength_value: 650, strength_unit: "mg", dosage_form: null, units_per_dose: 1, unit_type: "tablet", dose_pattern: null, frequency: BD, as_needed: false, timing: null, duration_value: 3, duration_unit: "days", route: null, source_text: "Paracetamol 650 mg ek goli din mein do baar", uncertain_fields: [] }] },
    "Bukhar teen din se. Paracetamol 650 mg ek goli din mein do baar.", "fixture");
  assert.equal(g.draft.medicines[0].duration_days, null); assert.ok(g.draft.medicines[0].clarify.some((c) => c.field === "duration_days"));
  assert.equal(g.draft.medicines[0].dose, "1 tablet");
  ok("symptom duration is not medicine duration (parser and AI guard)");
}
{
  const d = parseTranscript("Paracetamol 650 mg ek tablet din mein do baar, do din tak. Cetirizine 10 mg ek goli raat ko, paanch din.").draft;
  assert.deepEqual(d.medicines.map((m) => total(calculateQuantity(m))), ["4 tablets", "5 tablets"]);
  ok("two medicines calculate independently");
}
{
  const d = parseTranscript("Paracetamol 650 mg ek tablet din mein do baar, do din tak.").draft;
  const c = parseCorrection("Din mein do baar nahi, teen baar.", d);
  assert.ok(c.ok && c.field === "frequency" && c.after === TDS && c.notice?.includes("only medicine"));
  const before = calculateQuantity(d.medicines[0]);
  const after = calculateQuantity({ ...d.medicines[0], frequency: c.ok ? (c.value as string) : null });
  assert.equal(before.status === "calculated" && before.expression, "1 tablet × 2 times/day × 2 days = 4 tablets");
  assert.equal(after.status === "calculated" && after.expression, "1 tablet × 3 times/day × 2 days = 6 tablets");
  const two = parseTranscript("Paracetamol 650 mg ek tablet din mein do baar, do din tak. Cetirizine 10 mg ek goli raat ko, paanch din.").draft;
  assert.ok(!parseCorrection("Din mein do baar nahi, teen baar.", two).ok, "unnamed correction with two medicines asks which one");
  assert.ok(!parseCorrection("Paracetamol din mein ek baar nahi, teen baar.", d).ok, "stated old frequency must match the draft");
  ok("voice correction recalculates: 1×2×2=4 → 1×3×2=6; never applied to the wrong line");
}
{
  const r = q("½ tablet", TDS, 5);
  assert.equal(total(r), "7½ tablets"); assert.equal(r.status === "calculated" && fmtFrac(r.total), "7½");
  const m = { ...parseTranscript("Amlodipine 5 mg aadhi goli din mein teen baar, paanch din.").draft.medicines[0] };
  assert.equal(m.dose, "½ tablet");
  assert.ok(validateDraft({ draft: { diagnosis: "x", medicines: [m], advice: [], follow_up_days: 3 }, unplaced: [], acknowledged: [], parser: "deterministic" }).some((i) => i.key.endsWith("-split")));
  ok("fractional total 7½ is not rounded and requires review");
}
{
  // 24. Revision invalidation: confirm -> edit -> old snapshot keeps its quantity; new revision recalculated.
  const p = parseTranscript("Paracetamol 650 mg ek tablet din mein do baar, do din tak.");
  p.draft.medicines = p.draft.medicines.map((m) => confirmCandidate(m, viewMatch(m).effective!.key));
  const now = new Date().toISOString();
  const rx: Prescription = { id: "rx-qtest", patientId: "p-qtest", createdAt: now, updatedAt: now, status: "draft", source: "typed", parser: "deterministic", transcriptRaw: "", transcriptEdited: "", draft: p.draft, unplaced: [], parserNotes: [], acknowledged: [], changes: [], confirmation: null, followUp: { status: "none", at: null }, revision: 0 };
  const c1 = planConfirm(rx, [], [], { expectedFingerprint: fingerprint(rx.draft), idempotencyKey: "k-q-00001" }, now);
  assert.ok(c1.ok); assert.equal(c1.revision.medicines[0].quantity.totalLabel, "4 tablets");
  const edited = structuredClone(c1.rx.draft); edited.medicines[0].frequency = TDS;
  const p2 = planDraftPatch(c1.rx, [c1.revision], [], { draft: edited }, now);
  assert.ok(p2.ok && p2.rx.status === "draft" && p2.writes.revisions[0].status === "superseded");
  assert.equal(p2.writes.revisions[0].medicines[0].quantity.totalLabel, "4 tablets", "superseded snapshot unchanged");
  const c2 = planConfirm(p2.rx, p2.writes.revisions, [], { expectedFingerprint: fingerprint(edited), idempotencyKey: "k-q-00002" }, now);
  assert.ok(c2.ok && c2.revision.revision === 2 && c2.revision.medicines[0].quantity.totalLabel === "6 tablets");
  assert.equal(c2.revision.medicines[0].catalogueRef?.key, "med:paracetamol");
  ok("edit after confirmation: old revision superseded with its old total; new revision recalculated");
}

// ================================================================ phrases (Hindi / Hinglish / English / Devanagari)
{
  const cases: [string, Partial<DraftMedicine>][] = [
    ["Cetirizine 10 mg do goli raat ko, teen din.", { dose: "2 tablets", duration_days: 3 }],
    ["Amlodipine 5 mg aadhi goli roz ek baar, paanch din tak.", { dose: "½ tablet", frequency: OD, duration_days: 5 }],
    ["Metformin 500 mg one tablet twice daily for 7 days.", { dose: "1 tablet", frequency: BD, duration_days: 7 }],
    ["Paracetamol 500 mg two tablets three times daily, 3 days.", { dose: "2 tablets", frequency: TDS, duration_days: 3 }],
    ["Pantoprazole 40 mg ek goli subah shaam, das din.", { dose: "1 tablet", frequency: F("BD"), duration_days: 10 }],
    ["Paracetamol 650 mg ek goli din mein ek baar, paanch din tak.", { dose: "1 tablet", frequency: OD, duration_days: 5 }],
    ["पैरासिटामोल 650 mg एक गोली दिन में दो बार दो दिन तक", { dose: "1 tablet", frequency: BD, duration_days: 2 }],
    ["Azithromycin 500 mg ek goli muh se roz ek baar, teen din.", { route: "Oral", frequency: OD, duration_days: 3 }],
    ["Paracetamol 500 mg ek goli din mein do baar, ek mahina.", { duration_days: null }],
  ];
  for (const [text, want] of cases) {
    const m = parseTranscript(text).draft.medicines[0];
    for (const [k, v] of Object.entries(want)) assert.deepEqual((m as unknown as Record<string, unknown>)[k], v, `${text} → ${k}`);
  }
  assert.ok(parseTranscript("Paracetamol 500 mg ek goli din mein do baar, ek mahina.").draft.medicines[0].clarify.some((c) => c.field === "duration_days"), "months are clarified, not converted");
  const hi = buildPatientScript({ diagnosis: null, medicines: [parseTranscript("Metformin 500 mg 1-0-1 ek goli, paanch din tak.").draft.medicines[0]], advice: [], follow_up_days: null }, { name: "Asha" }, "hi");
  assert.ok(hi[1].text.includes("सुबह 1, दोपहर 0, रात 1"), "slot pattern spoken in patient language, values unchanged");
  ok("Hindi / Hinglish / English / Devanagari dose, frequency, duration & route phrases");
}

console.log(`MEDICINE REGISTRY, MATCHING & QUANTITY CHECKS PASSED (${n})`);
