import assert from "node:assert/strict";
import { parseTranscript, toSchemaDraft } from "../lib/parser";
import { parseCorrection } from "../lib/correction";
import { validateDraft, blockers } from "../lib/validate";
import { SAMPLE_TRANSCRIPT, SAMPLE_CORRECTION } from "../lib/types";
import { DraftSchema } from "../lib/schema";

const r = parseTranscript(SAMPLE_TRANSCRIPT);
const d = toSchemaDraft(r.draft);
console.log(JSON.stringify(d, null, 2), r.unplaced, r.notes);
DraftSchema.parse(d);
assert.equal(d.medicines.length, 2);
const [pcm, azi] = d.medicines;
assert.deepEqual(pcm, { name: "Paracetamol", strength: "650 mg", dose: null, frequency: "Three times a day (TDS)", timing: "After food", duration_days: 5 });
assert.deepEqual(azi, { name: "Azithromycin", strength: "500 mg", dose: null, frequency: "Once a day (OD)", timing: null, duration_days: 3 });
assert.equal(d.follow_up_days, 5);
assert.deepEqual(d.advice, ["Garam paani se gargle."]);
assert.ok(d.diagnosis?.toLowerCase().includes("throat infection"));
assert.equal(r.unplaced.length, 0);

// Doses must not be inferred -> blockers present
const issues = validateDraft({ ...r, acknowledged: [], parser: "deterministic" });
assert.equal(blockers(issues).filter((i) => i.field === "dose").length, 2);

// Correction touches only azithromycin duration
const c = parseCorrection(SAMPLE_CORRECTION, r.draft);
assert.ok(c.ok);
if (c.ok) { assert.equal(c.field, "duration_days"); assert.equal(c.value, 5); assert.equal(c.medId, r.draft.medicines[1].id); assert.equal(c.before, "3 days"); }

// Unknown speech must not fabricate
const u = parseTranscript("Patient ko dekha. Xylomax 200 do teen baar.");
console.log(JSON.stringify(toSchemaDraft(u.draft)), u.unplaced, u.draft.medicines[0]?.clarify, u.draft.medicines[0]?.notes);
assert.equal(u.draft.medicines[0].name, "Xylomax");
assert.equal(u.draft.medicines[0].strength, null);
assert.equal(u.draft.medicines[0].frequency, null);
assert.equal(u.draft.medicines[0].duration_days, null);
assert.equal(u.draft.diagnosis, null);

// Fuzzy suggestion is not substituted
const f = parseTranscript("Azitromycin 500 mg ek baar roz, teen din.");
assert.equal(f.draft.medicines[0].name, "Azitromycin");
assert.equal(f.draft.medicines[0].catalogId, null);
console.log(f.draft.medicines[0].notes);

// Duplicate ingredient
const dup = parseTranscript("Crocin 500 mg ek goli teen baar, teen din. Paracetamol 650 ek goli do baar, teen din.");
assert.ok(validateDraft({ ...dup, acknowledged: [], parser: "deterministic" }).some((i) => i.key.startsWith("dup-paracetamol")));
console.log("ALL PARSER CHECKS PASSED");

// Real scribe_v2_medical output for the synthetic sample (Devanagari + Latin). Must not fabricate or drop text.
const deva = parseTranscript("बुखार तीन दिन से throat infection paracetamol 650 दिन में तीन बार खाने के बाद पांच दिन azithromycin 500 एक बार रोज तीन दिन");
const dd = toSchemaDraft(deva.draft);
// Round 3: Devanagari frequency / duration / meal-timing phrases are now read offline (fixed list). Dose was not dictated -> null.
assert.deepEqual(dd.medicines.map((m) => [m.name, m.strength, m.dose, m.frequency, m.timing, m.duration_days]), [["Paracetamol", "650 mg", null, "Three times a day (TDS)", "After food", 5], ["Azithromycin", "500 mg", null, "Once a day (OD)", null, 3]]);
assert.ok(dd.diagnosis?.includes("बुखार") || deva.unplaced.some((u) => u.includes("बुखार")), "pre-medicine text must not be dropped");
assert.ok(deva.notes.some((n) => n.includes("Devanagari")));
console.log("DEVANAGARI CHECKS PASSED");

// ---------- Gemini extraction post-processing (fixtures shaped like Gemini output; no network) ----------
import { fromExtraction, ExtractionSchema } from "../lib/ai/extraction";
const base = { complaints: null, diagnosis: null, medicines: [], advice: [], follow_up_days: null, unplaced: [], ignored_background: [], detected_languages: ["hi"] };
// Round 3 extraction shape: dose and duration are captured as separate structured fields.
const med = (o: object) => ({ name: null, name_as_spoken: null, strength: null, strength_value: null, strength_unit: null, dosage_form: null, units_per_dose: null, unit_type: null, dose_pattern: null, frequency: null, as_needed: false, timing: null, duration_value: null, duration_unit: null, route: null, source_text: "", uncertain_fields: [], ...o });

// TEST A (Devanagari) — catalog unit with note, dose/duration stay blockers, nothing inferred.
const tA = "बुखार है तीन दिन से पैरासिटामोल 650 दिन में तीन बार";
const gA = fromExtraction({ ...base, complaints: "Fever for 3 days", medicines: [
  med({ name: "Paracetamol", name_as_spoken: "पैरासिटामोल", strength: "650", frequency: "Three times a day (TDS)", source_text: "पैरासिटामोल 650 दिन में तीन बार" }),
  med({ name: "Ibuprofen", name_as_spoken: "Ibuprofen", strength: "400 mg" }), // hallucinated: not in transcript
] }, tA, "fixture");
assert.equal(gA.draft.medicines.length, 1, "hallucinated medicine must be discarded");
assert.ok(gA.notes.some((n) => n.includes("Ibuprofen") && n.includes("discarded")));
const pA = gA.draft.medicines[0];
assert.equal(pA.catalogId, "paracetamol"); assert.equal(pA.strength, "650 mg"); assert.equal(pA.dose, null); assert.equal(pA.timing, null); assert.equal(pA.duration_days, null);
assert.equal(gA.draft.diagnosis, "Complaint: Fever for 3 days");
const iA = blockers(validateDraft({ ...gA, acknowledged: [], parser: "ai" }));
assert.ok(iA.some((i) => i.field === "dose") && iA.some((i) => i.field === "duration_days"), "missing-field blockers retained");

// TEST D — unknown medicine kept, flagged, never substituted.
const gD = fromExtraction({ ...base, medicines: [med({ name: "Xylomax", name_as_spoken: "Xylomax", strength: "200 mg", source_text: "Xylomax 200 mg" })] }, "Xylomax 200 mg ek goli roz", "fixture");
assert.equal(gD.draft.medicines[0].name, "Xylomax"); assert.equal(gD.draft.medicines[0].catalogId, null);
assert.ok(blockers(validateDraft({ ...gD, acknowledged: [], parser: "ai" })).some((i) => i.message.includes("not in the Parchi catalogue")));

// Spelling substitution by the model must require doctor acceptance.
const gS = fromExtraction({ ...base, medicines: [med({ name: "Azithromycin", name_as_spoken: "Azitromycin", strength: "500 mg", source_text: "Azitromycin 500 mg" })] }, "Azitromycin 500 mg roz", "fixture");
assert.ok(gS.draft.medicines[0].clarify.some((c) => c.field === "name"));

// Non-standard frequency / uncertain fields become blockers; invalid shapes are rejected.
const gU = fromExtraction({ ...base, medicines: [med({ name: "Paracetamol", name_as_spoken: "Paracetamol", strength: "500 mg", frequency: "every 6 hours", uncertain_fields: ["duration_days"], duration_value: 3, duration_unit: "days", source_text: "Paracetamol 500 mg" })] }, "Paracetamol 500 mg har chhe ghante", "fixture");
assert.equal(gU.draft.medicines[0].frequency, null);
assert.ok(gU.draft.medicines[0].clarify.some((c) => c.field === "frequency") && gU.draft.medicines[0].clarify.some((c) => c.field === "duration_days"));
assert.equal(ExtractionSchema.safeParse({ ...base, medicines: [{ name: "X" }] }).success, false);

// TEST C — empty-but-valid extraction is reported, not presented as content.
const gC = fromExtraction({ ...base, complaints: "Cough for 2 days" }, "Patient ko do din se khansi hai.", "fixture");
assert.equal(gC.draft.medicines.length, 0); assert.equal(gC.draft.diagnosis, "Complaint: Cough for 2 days");
console.log("GEMINI POST-PROCESSING CHECKS PASSED");

// Regression (live Test B): strength inside name_as_spoken must NOT be treated as a renamed medicine.
const gB = fromExtraction({ ...base, medicines: [med({ name: "Paracetamol", name_as_spoken: "Paracetamol 650", strength: "650", frequency: "Three times a day (TDS)", source_text: "Paracetamol 650 दिन में तीन बार" })] }, "Paracetamol 650 दिन में तीन बार", "fixture");
assert.equal(gB.draft.medicines[0].clarify.some((c) => c.field === "name"), false);
console.log("NAME-GUARD REGRESSION PASSED");

// ---------- Gemini correction resolver (fixtures shaped like Gemini output; no network) ----------
import { resolveAiCorrection } from "../lib/ai/correctionAi";
const cd = parseTranscript(SAMPLE_TRANSCRIPT).draft; // Paracetamol TDS x5, Azithromycin OD x3, follow-up 5
const [pcmId, aziId] = cd.medicines.map((m) => m.id);
const ch = (o: object) => ({ status: "change", medicine_id: null, field: null, new_value: null, stated_previous_value: null, evidence: null, clarification_question: null, ...o });

const f1 = resolveAiCorrection(ch({ medicine_id: pcmId, field: "frequency", new_value: "Once a day (OD)", evidence: "दिन में paracetamol 650 एक ही बार" }), cd, "दिन में paracetamol 650 एक ही बार", "fx");
assert.ok(f1.ok && f1.field === "frequency" && f1.medId === pcmId && f1.before === "Three times a day (TDS)" && f1.after === "Once a day (OD)");
const f2 = resolveAiCorrection(ch({ medicine_id: aziId, field: "duration_days", new_value: "5", stated_previous_value: "3", evidence: "teen din nahi, paanch din" }), cd, "Azithromycin teen din nahi, paanch din", "fx");
assert.ok(f2.ok && f2.value === 5 && f2.before === "3 days");
// stated old value disagrees with draft -> clarify, no change
const f3 = resolveAiCorrection(ch({ medicine_id: aziId, field: "duration_days", new_value: "7", stated_previous_value: "4", evidence: "chaar din nahi saat din" }), cd, "Azithromycin chaar din nahi saat din", "fx");
assert.ok(!f3.ok && f3.clarify);
// unknown medicine id / clarify status / untraceable evidence / non-standard frequency / unitless strength not in catalog
assert.ok(!resolveAiCorrection(ch({ medicine_id: "nope", field: "duration_days", new_value: "5", evidence: "paanch din" }), cd, "dawai paanch din", "fx").ok);
const f4 = resolveAiCorrection(ch({ status: "clarify", clarification_question: "Which medicine?" }), cd, "dawai paanch din kar do", "fx");
assert.ok(!f4.ok && f4.clarify && f4.error === "Which medicine?");
assert.ok(!resolveAiCorrection(ch({ medicine_id: pcmId, field: "duration_days", new_value: "10", evidence: "das din" }), cd, "Paracetamol paanch din", "fx").ok);
assert.ok(!resolveAiCorrection(ch({ medicine_id: pcmId, field: "frequency", new_value: "every 6 hours", evidence: "har chhe ghante" }), cd, "Paracetamol har chhe ghante", "fx").ok);
assert.ok(!resolveAiCorrection(ch({ medicine_id: pcmId, field: "strength", new_value: "750", evidence: "750" }), cd, "Paracetamol 750", "fx").ok);
const f5 = resolveAiCorrection(ch({ field: "follow_up_days", new_value: "7", evidence: "saat din baad dikhana" }), cd, "saat din baad dikhana", "fx");
assert.ok(f5.ok && f5.medId === null && f5.value === 7);
console.log("GEMINI CORRECTION RESOLVER CHECKS PASSED");

// ---------- Spoken patient script (TTS input) ----------
import { numberToWords, spokenDose, spokenStrength } from "../lib/spoken";
import { buildPatientScript, scriptToSpeech } from "../lib/script";
assert.equal(numberToWords(650, "hi"), "छह सौ पचास"); assert.equal(numberToWords(650, "mr"), "सहाशे पन्नास");
assert.equal(numberToWords(5, "hi"), "पाँच"); assert.equal(numberToWords(5, "mr"), "पाच"); assert.equal(numberToWords(1000, "hi"), "एक हज़ार");
assert.equal(numberToWords(21.8, "hi"), "21.8"); // decimals untouched
assert.equal(spokenStrength("500 mg", "hi"), "पाँच सौ मिलीग्राम"); assert.equal(spokenStrength("400/325 mg", "hi"), "400/325 मिलीग्राम");
assert.equal(spokenDose("1 tablet", "mr"), "एक गोळी"); assert.equal(spokenDose("2 tablets", "hi"), "दो गोलियाँ"); assert.equal(spokenDose("half a teaspoonful", "hi"), "half a teaspoonful");
const sd = parseTranscript(SAMPLE_TRANSCRIPT).draft; sd.medicines.forEach((m) => (m.dose = "1 tablet"));
const hiTxt = scriptToSpeech(buildPatientScript(sd, { name: "Asha Kumari (Synthetic)" }, "hi", { spoken: true }));
assert.ok(hiTxt.includes("पैरासिटामोल छह सौ पचास मिलीग्राम, एक गोली, दिन में तीन बार, खाने के बाद, पाँच दिन तक"));
assert.ok(hiTxt.includes("एज़िथ्रोमाइसिन पाँच सौ मिलीग्राम, एक गोली, दिन में एक बार, तीन दिन तक")); // no timing invented
assert.ok(!/\d/.test(hiTxt.replace(/Garam paani se gargle\./, "")), "all numbers spoken as words");
assert.ok(!/(bukhar|fever|infection|बुखार)/i.test(hiTxt), "no diagnosis/indication added to patient audio");
// Greeting: full name (demo marker removed), medicine count in words, no "sample/demo" wording.
assert.ok(hiTxt.startsWith(`नमस्ते Asha Kumari जी। आपके डॉक्टर ने आपके लिए ${numberToWords(sd.medicines.length, "hi")} दवाइयाँ लिखी हैं।`), hiTxt.slice(0, 80));
assert.ok(!/(नमूना|नमुना|डेमो|demo|sample|synthetic)/i.test(hiTxt));
const mrTxt = scriptToSpeech(buildPatientScript(sd, { name: "Asha" }, "mr", { spoken: true }));
assert.ok(mrTxt.includes("सहाशे पन्नास मिलीग्रॅम") && mrTxt.includes("पाच दिवसांनी"));
assert.ok(mrTxt.startsWith("नमस्कार Asha. तुमच्या डॉक्टरांनी") && !/(नमुना|डेमो)/.test(mrTxt));
console.log("SPOKEN SCRIPT CHECKS PASSED");
