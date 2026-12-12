/**
 * Round 3 · Step 2 correction — smart dosage-form recognition (offline, deterministic):  npm run test:form
 */
import assert from "node:assert/strict";
import { parseTranscript } from "../lib/parser";
import { parseCorrection } from "../lib/correction";
import { resolveAiCorrection } from "../lib/ai/correctionAi";
import { fromExtraction } from "../lib/ai/extraction";
import { blockers, fingerprint, validateDraft, type Issue } from "../lib/validate";
import { confirmCandidate, viewMatch } from "../lib/medicines/draftMatch";
import { formsSpoken, setFormByDoctor } from "../lib/medicines/form";
import { calculateQuantity } from "../lib/medicines/quantity";
import { planConfirm } from "../lib/data/approval";
import { buildPatientScript } from "../lib/script";
import type { DraftMedicine, DraftState, Prescription } from "../lib/types";
import { FREQUENCIES } from "../lib/vocab";

const BD_ME = FREQUENCIES.find((f) => f.code === "BD")!.label;
let n = 0;
const ok = (l: string) => { n++; console.log(`  ok ${String(n).padStart(2)}  ${l}`); };
const one = (t: string) => parseTranscript(t).draft.medicines[0];
const issues = (meds: DraftMedicine[], parser: "deterministic" | "ai" = "deterministic"): Issue[] =>
  validateDraft({ draft: { diagnosis: "x", medicines: meds, advice: [], follow_up_days: 3 }, unplaced: [], acknowledged: [], parser });
const formIssues = (m: DraftMedicine) => issues([m]).filter((i) => i.field === "dosageForm");
const total = (m: Pick<DraftMedicine, "dose" | "frequency" | "duration_days" | "dosageForm">) => { const q = calculateQuantity(m); return q.status === "calculated" ? q.totalLabel : `not:${q.reason}`; };
const gem = (o: object) => ({ name: null, name_as_spoken: null, strength: null, strength_value: null, strength_unit: null, dosage_form: null, units_per_dose: null, unit_type: null, dose_pattern: null, frequency: null, as_needed: false, timing: null, duration_value: null, duration_unit: null, route: null, source_text: "", uncertain_fields: [], ...o });
const base = { complaints: null, diagnosis: null, advice: [], follow_up_days: null, unplaced: [], ignored_background: [], detected_languages: ["hi"] };

// spoken form vocabulary (Hindi / Hinglish / English / Devanagari)
for (const [t, f] of [["ek goli", "tablet"], ["गोली", "tablet"], ["1 tab", "tablet"], ["one tablet", "tablet"], ["capsule", "capsule"], ["कैप्सूल", "capsule"], ["2 cap", "capsule"], ["syrup", "syrup"], ["सिरप", "syrup"], ["suspension", "suspension"], ["liquid", "oral liquid"], ["drops", "drops"], ["ड्रॉप्स", "drops"], ["injection", "injection"], ["sachet", "sachet"], ["powder", "powder"]] as const)
  assert.equal(formsSpoken(t)[0]?.form, f, t);

// 1. Paracetamol 650 mg ek goli => tablet (the brief's example, end to end)
{
  const m = one("Paracetamol 650 mg, ek goli subah shaam, paanch din tak.");
  assert.deepEqual([m.name, m.strength, m.dosageForm, m.dosageFormSource, m.dose, m.frequency, m.duration_days], ["Paracetamol", "650 mg", "tablet", "explicitly_dictated", "1 tablet", BD_ME, 5]);
  assert.equal(total(m), "10 tablets");
  assert.equal(formIssues(m).length, 0, "no form question");
  ok("“Paracetamol 650 mg, ek goli subah shaam, paanch din tak” → tablet, 1 tablet, morning & evening, 5 days, 10 tablets — no form question");
}
// 2. Dolo 650 one tablet => tablet
{
  const m = one("Dolo 650 one tablet twice daily for 3 days.");
  assert.deepEqual([m.name, m.strength, m.dosageForm, m.dosageFormSource, m.dose], ["Dolo 650", "650 mg", "tablet", "explicitly_dictated", "1 tablet"]);
  assert.equal(formIssues(m).length, 0); assert.equal(total(m), "6 tablets");
  ok("“Dolo 650 one tablet” → tablet (dictated), no conflict");
}
// 3. Paracetamol syrup 5 ml => liquid; 5 ml is a dose, not a strength; no tablet arithmetic
{
  const m = one("Paracetamol syrup 5 ml din mein teen baar, teen din.");
  assert.deepEqual([m.dosageForm, m.dosageFormSource, m.dose, m.strength], ["syrup", "explicitly_dictated", "5 ml", null]);
  assert.equal(total(m), "not:unsupported_unit");
  assert.equal(one("Paracetamol syrup 250 mg/5 ml, 5 ml din mein teen baar, teen din.").strength, "250 mg/5 ml", "concentration is the strength");
  assert.equal(one("पैरासिटामोल सिरप 5 ml दिन में तीन बार").dosageForm, "syrup");
  ok("“Paracetamol syrup 5 ml” → syrup, dose 5 ml (not strength), no tablet total");
}
// 4. Paracetamol alone => unresolved form (never assumed tablet)
{
  const m = one("Paracetamol din mein do baar, paanch din.");
  assert.deepEqual([m.dosageForm, m.dosageFormSource], [null, "unresolved"]);
  const fi = formIssues(m);
  assert.equal(fi.length, 1); assert.equal(fi[0].level, "blocker"); assert.match(fi[0].message, /tablet, syrup or another form\?/);
  ok("bare “Paracetamol” → form unresolved, asked once");
}
// 5. Verified unique product => proposed form, approved only with the doctor's match confirmation
{
  const m = one("Dolo 650 din mein do baar, teen din.");
  assert.deepEqual([m.dosageForm, m.dosageFormSource], ["tablet", "verified_catalogue_inference"]);
  const iss = issues([m]);
  assert.equal(iss.filter((i) => i.field === "dosageForm").length, 0, "no separate form question");
  assert.ok(iss.some((i) => i.key.endsWith("-match-confirm") && i.level === "blocker" && i.message.includes("documented form: tablet")), "proposal is part of the match the doctor must confirm");
  const confirmed = confirmCandidate({ ...m, dose: null }, viewMatch(m).effective!.key);
  assert.equal(confirmed.dosageFormSource, "verified_catalogue_inference");
  ok("“Dolo 650” (no form word) → tablet PROPOSED from Micro Labs' documented product; approved via Confirm match");
}
// 6. Multiple possible forms => clarification with options
{
  const m = one("Paracetamol 650 mg din mein do baar, paanch din.");
  assert.equal(m.dosageForm, null, "generic + strength is NOT inferred (registry lists only oral solids)");
  const v = viewMatch(m);
  assert.equal(v.effective?.medicineId, "paracetamol");
  const crocin = one("Crocin din mein teen baar, teen din.");
  assert.equal(crocin.dosageForm, null);
  assert.equal(formIssues(crocin).length, 1);
  const two = one("Paracetamol 650 mg ek goli aur syrup din mein do baar.");
  assert.equal(two.dosageForm, null); assert.ok(issues([two]).some((i) => i.key.endsWith("-form-conflict")), "two forms dictated → one clarification");
  ok("multiple possible forms → one clarification (generic, ambiguous family, or two forms dictated)");
}
// 7. No repeat clarification when form is known — incl. the ROOT CAUSE (Gemini omitting form/unit for “ek goli”)
{
  const t = "Paracetamol 650 mg, ek goli subah shaam, paanch din tak.";
  const g = fromExtraction({ ...base, medicines: [gem({ name: "Paracetamol", name_as_spoken: "Paracetamol", strength: "650 mg", strength_value: 650, strength_unit: "mg", units_per_dose: 1, unit_type: null, dosage_form: null, frequency: BD_ME, duration_value: 5, duration_unit: "days", source_text: "Paracetamol 650 mg, ek goli subah shaam, paanch din tak", uncertain_fields: ["dose", "duration_days"] })] }, t, "fixture");
  const gm = g.draft.medicines[0];
  assert.deepEqual([gm.dose, gm.dosageForm, gm.dosageFormSource, gm.duration_days], ["1 tablet", "tablet", "explicitly_dictated", 5]);
  assert.equal(gm.clarify.length, 0, "AI uncertainty confirmed by the dictated words is not re-asked");
  const gi = issues([gm], "ai");
  assert.ok(!gi.some((i) => ["dosageForm", "dose", "duration_days"].includes(i.field ?? "")), JSON.stringify(gi));
  assert.equal(total(gm), "10 tablets");
  // a model-reported form that was never dictated is not recorded
  const g2 = fromExtraction({ ...base, medicines: [gem({ name: "Paracetamol", name_as_spoken: "Paracetamol", strength: "650 mg", dosage_form: "tablet", frequency: BD_ME, source_text: "Paracetamol 650 mg subah shaam" })] }, "Paracetamol 650 mg subah shaam", "fixture");
  assert.equal(g2.draft.medicines[0].dosageForm, null);
  ok("known form never re-asked; Gemini output missing form/unit for “ek goli” fixed from the dictated words");
}
// 8. Voice correction changes tablet → syrup (dependent dose cleared, never converted)
{
  const d: DraftState = parseTranscript("Paracetamol 650 mg ek goli din mein do baar, do din tak.").draft;
  const c = parseCorrection("Tablet nahi, syrup hai.", d);
  assert.ok(c.ok && c.field === "dosageForm" && c.before === "tablet" && c.after === "syrup");
  assert.deepEqual(c.ok && c.related?.map((r) => [r.field, r.before, r.value]), [["dose", "1 tablet", null]]);
  const after = { ...d.medicines[0], dosageForm: "syrup", dose: null };
  assert.equal(total(after), "not:unsupported_unit");
  assert.equal(total({ ...d.medicines[0], dosageForm: "syrup" }), "not:conflict", "a tablet dose under a syrup form is never calculated");
  assert.ok(!parseCorrection("Capsule nahi, syrup hai.", d).ok, "stated old form must match the draft");
  const ai = resolveAiCorrection({ status: "change", medicine_id: d.medicines[0].id, field: "dosage_form", new_value: "syrup", stated_previous_value: "tablet", evidence: "Tablet nahi, syrup hai", clarification_question: null }, d, "Tablet nahi, syrup hai", "fx");
  assert.ok(ai.ok && ai.field === "dosageForm" && ai.related?.[0].field === "dose");
  const byDoctor = setFormByDoctor(d.medicines[0], "syrup");
  assert.deepEqual([byDoctor.dosageForm, byDoctor.dosageFormSource, byDoctor.dose], ["syrup", "doctor_selected", null]);
  ok("“Tablet nahi, syrup hai” → form syrup, tablet dose cleared (previewed), no tablet total");
}
// 9. Voice correction changes dose quantity
{
  const d = parseTranscript("Paracetamol 650 mg ek tablet din mein do baar, do din tak.").draft;
  const c = parseCorrection("Ek tablet nahi, do tablets.", d);
  assert.ok(c.ok && c.field === "dose" && c.before === "1 tablet" && c.after === "2 tablets" && !c.related);
  assert.equal(total({ ...d.medicines[0], dose: "2 tablets" }), "8 tablets");
  assert.ok(!parseCorrection("Do tablet nahi, teen tablets.", d).ok, "stated old dose must match");
  ok("“Ek tablet nahi, do tablets” → 2 tablets; total 4 → 8");
}
// 10. Quantity remains accurate
{
  assert.equal(total(one("Paracetamol 650 mg ek tablet din mein do baar, paanch din.")), "10 tablets");
  assert.equal(total(one("Omeprazole 20 mg ek capsule roz ek baar, saat din.")), "7 capsules");
  assert.equal(total(one("Amlodipine 5 mg aadhi goli din mein do baar, chaar din.")), "4 tablets");
  const d = parseTranscript("Paracetamol 650 mg ek tablet din mein do baar, do din tak.").draft;
  const c = parseCorrection("Din mein do baar nahi, teen baar.", d);
  assert.ok(c.ok); assert.equal(total({ ...d.medicines[0], frequency: c.value as string }), "6 tablets");
  ok("tablet / capsule / half-tablet totals and frequency correction unchanged");
}
// 11. Explicit form conflicting with the verified catalogue → doctor review
{
  const m = one("Dolo 650 syrup 5 ml din mein do baar.");
  assert.deepEqual([m.dosageForm, m.dosageFormSource], ["syrup", "explicitly_dictated"]);
  const c = issues([m]).find((i) => i.key.endsWith("-form-conflict"));
  assert.ok(c && c.level === "blocker" && /documented as a tablet/.test(c.message));
  ok("“Dolo 650 syrup” → dictated form kept, conflict with documented tablet blocks confirmation");
}
// 12. Approval remains safe (server-side planner refuses unresolved form; accepts after the doctor's choice)
{
  let m = one("Paracetamol 650 mg din mein do baar, paanch din.");
  m = { ...confirmCandidate(m, viewMatch(m).effective!.key), dose: "1 tablet", timing: "After food" };
  m = { ...m, dosageForm: null, dosageFormSource: "unresolved" };
  const now = new Date().toISOString();
  const rx = (meds: DraftMedicine[]): Prescription => ({ id: "rx-form", patientId: "p-form", createdAt: now, updatedAt: now, status: "draft", source: "typed", parser: "deterministic", transcriptRaw: "", transcriptEdited: "", draft: { diagnosis: "x", medicines: meds, advice: [], follow_up_days: 3 }, unplaced: [], parserNotes: [], acknowledged: [], changes: [], confirmation: null, followUp: { status: "none", at: null }, revision: 0 });
  const refused = planConfirm(rx([m]), [], [], { expectedFingerprint: fingerprint(rx([m]).draft), idempotencyKey: "k-form-001" }, now);
  assert.ok(!refused.ok && refused.status === 422 && refused.issues?.some((i) => i.key.endsWith("-form")));
  const chosen = setFormByDoctor(m, "tablet");
  const done = planConfirm(rx([chosen]), [], [], { expectedFingerprint: fingerprint(rx([chosen]).draft), idempotencyKey: "k-form-002" }, now);
  assert.ok(done.ok); assert.deepEqual([done.revision.medicines[0].dosageForm, done.revision.medicines[0].dosageFormSource, done.revision.medicines[0].quantity.totalLabel], ["tablet", "doctor_selected", "10 tablets"]);
  // a catalogue proposal is stored as approved only through the confirmed product
  let dolo = one("Dolo 650 din mein do baar, paanch din.");
  dolo = { ...confirmCandidate(dolo, viewMatch(dolo).effective!.key), timing: "After food" };
  assert.equal(dolo.dose, null);
  dolo = { ...dolo, dose: "1 tablet" };
  const r2 = planConfirm(rx([dolo]), [], [], { expectedFingerprint: fingerprint(rx([dolo]).draft), idempotencyKey: "k-form-003" }, now);
  assert.ok(r2.ok);
  ok("confirmation refused while form is unresolved; snapshot records form + provenance + total");
}
// 14. PDF and patient-audio script paths still work for tablet and syrup lines
{
  const d = parseTranscript("Paracetamol 650 mg ek goli din mein do baar, do din tak. Cetirizine syrup 5 ml raat ko, paanch din.").draft;
  const script = buildPatientScript(d, { name: "Asha" }, "hi");
  assert.ok(script[1].text.includes("1 गोली") && script[2].text.includes("5 ml"));
  ok("patient script still built from the confirmed fields (tablet + syrup lines)");
}
console.log(`SMART DOSAGE-FORM CHECKS PASSED (${n})`);
