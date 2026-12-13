import { z } from "zod";
import { lookupExact, catalogById } from "../catalog";
import { refreshMatch } from "../medicines/draftMatch";
import { formsSpoken } from "../medicines/form";
import { parseDuration } from "../parser";
import { detectDose } from "../vocab";
import { formatDose, parseQuantity, slotLabel, type UnitType } from "../medicines/quantity";
import { uid, type ParseResult } from "../parser";
import { DraftSchema } from "../schema";
import type { Clarification, DraftMedicine } from "../types";
import { DEVANAGARI_NUMBERS, FREQUENCIES, MAX_UNITS_PER_DOSE, NUMBER_WORDS, TIMINGS } from "../vocab";

/**
 * What the AI model must return. A superset of the public draft schema:
 * extra fields carry traceability and uncertainty metadata used only during review.
 */
export const UNCERTAIN_FIELDS = ["name", "strength", "dose", "frequency", "timing", "duration_days"] as const;

export const UNIT_TYPES = ["tablet", "capsule", "ml", "teaspoon", "drop", "sachet", "puff", "other"] as const;
export const DOSAGE_FORMS = ["tablet", "capsule", "syrup", "suspension", "drops", "sachet", "powder", "injection", "cream", "ointment", "inhaler", "other"] as const;

/** One medicine, every field captured SEPARATELY and only if dictated. */
export const ExtractedMedicineSchema = z.object({
  name: z.string().nullable(),
  name_as_spoken: z.string().nullable(),
  strength: z.string().nullable(), // as spoken, e.g. "650 mg" or "650"
  strength_value: z.number().positive().nullable(),
  strength_unit: z.enum(["mg", "mcg", "g", "ml", "IU"]).nullable(),
  dosage_form: z.enum(DOSAGE_FORMS).nullable(),
  units_per_dose: z.number().positive().nullable(), // 1, 2, 0.5 — a COUNT, never the strength
  unit_type: z.enum(UNIT_TYPES).nullable(),
  dose_pattern: z.string().nullable(), // explicit slot pattern only, e.g. "1-0-1"
  frequency: z.string().nullable(),
  as_needed: z.boolean(),
  timing: z.string().nullable(),
  duration_value: z.number().int().positive().nullable(),
  duration_unit: z.enum(["days", "weeks", "months"]).nullable(),
  route: z.string().nullable(),
  source_text: z.string(),
  uncertain_fields: z.array(z.enum(UNCERTAIN_FIELDS)),
});
export type ExtractedMedicine = z.infer<typeof ExtractedMedicineSchema>;

export const ExtractionSchema = z.object({
  complaints: z.string().nullable(),
  diagnosis: z.string().nullable(),
  medicines: z.array(ExtractedMedicineSchema),
  advice: z.array(z.string()),
  follow_up_days: z.number().int().positive().nullable(),
  unplaced: z.array(z.string()),
  ignored_background: z.array(z.string()),
  detected_languages: z.array(z.string()),
});

export type Extraction = z.infer<typeof ExtractionSchema>;

/** Normalise for "was this actually in the transcript?" checks across scripts. */
const norm = (s: string) => s.normalize("NFC").toLowerCase().replace(/[\s.,;:!?।'"“”‘’()-]+/g, " ").trim();

export const isEmptyExtraction = (e: Extraction) =>
  !e.complaints && !e.diagnosis && !e.medicines.length && !e.advice.length && e.follow_up_days === null;

/** Combine complaint and diagnosis into the single schema field without promoting a symptom to a diagnosis. */
export function composeDiagnosis(e: Pick<Extraction, "complaints" | "diagnosis">): string | null {
  const parts = [e.complaints && `Complaint: ${e.complaints}`, e.diagnosis && `Diagnosis: ${e.diagnosis}`].filter(Boolean);
  return parts.length ? parts.join("; ") : null;
}

// ------------------------------------------------------------------ deterministic evidence checks

const ALL_NUMBER_WORDS = { ...NUMBER_WORDS, ...DEVANAGARI_NUMBERS };
/** Does the number appear in the text as digits or as a (Hindi/English/Devanagari) number word? */
function numberSpoken(n: number, text: string): boolean {
  const t = text.normalize("NFC").toLowerCase();
  if (new RegExp(`(^|[^\\d.])${n}([^\\d]|$)`).test(t.replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d))))) return true;
  return Object.entries(ALL_NUMBER_WORDS).some(([w, v]) => v === n && new RegExp(`(^|[^\\p{L}])${w}([^\\p{L}]|$)`, "u").test(t));
}
const HALF_WORDS = /aadhi|adhi|half|आधी|आधा|½|0\.5/i;
const ONE_AND_HALF = /dedh|derh|डेढ़|डेढ|1\.5|1½/i;
const UNIT_EVIDENCE = /goli|tablet|tab\b|capsule|cap\b|ml\b|chammach|teaspoon|sachet|packet|drop|puff|गोली|गोलियाँ|टैबलेट|कैप्सूल|चम्मच|बूंद/i;

/** Units-per-dose as a dose string, only when the count is traceable to the medicine's own spoken text. */
function doseFrom(m: ExtractedMedicine, evidence: string, notes: string[], clarify: Clarification[]): string | null {
  if (m.units_per_dose === null) return null;
  const q = m.units_per_dose;
  // The unit comes from the model, else from the spoken words themselves ("ek goli" -> tablet). Never from popularity.
  const spokenForm = formsSpoken(evidence).map((f) => f.form).find((f) => f === "tablet" || f === "capsule") ?? null;
  const unit: UnitType | null = m.unit_type && m.unit_type !== "other" ? m.unit_type : m.dosage_form === "tablet" || m.dosage_form === "capsule" ? m.dosage_form : spokenForm;
  if (m.strength_value !== null && q === m.strength_value) { notes.push("Units per dose looked like a copy of the strength; cleared for manual entry."); return null; }
  if ((unit === "tablet" || unit === "capsule") && q > MAX_UNITS_PER_DOSE) { clarify.push({ field: "dose", literal: `${q}`, reason: "Implausible count per dose — check it is not the strength" }); return null; }
  const spoken = q === 0.5 ? HALF_WORDS.test(evidence) : q === 1.5 ? ONE_AND_HALF.test(evidence) : Number.isInteger(q) && numberSpoken(q, evidence);
  if (!spoken || !UNIT_EVIDENCE.test(evidence)) { clarify.push({ field: "dose", literal: evidence || "—", reason: `The AI reported ${q} ${unit ?? "unit(s)"} per dose, but no dose phrase was found in this medicine's dictation` }); return null; }
  const frac = parseQuantity(String(q));
  if (!frac) { clarify.push({ field: "dose", literal: `${q}`, reason: "Dose quantity not representable exactly" }); return null; }
  if (!unit) { notes.push(`Dose count ${q} was spoken without a unit (tablet/capsule).`); return `${q}`; }
  return formatDose(frac, unit);
}

/** Duration in days, only for days/weeks and only if the number is in this medicine's own spoken text. */
function durationFrom(m: ExtractedMedicine, evidence: string, clarify: Clarification[]): number | null {
  if (m.duration_value === null) return null;
  if (m.duration_unit === "months") { clarify.push({ field: "duration_days", literal: `${m.duration_value} month(s)`, reason: "Months have no fixed number of days. Enter the duration in days" }); return null; }
  if (!numberSpoken(m.duration_value, evidence)) {
    clarify.push({ field: "duration_days", literal: evidence || "—", reason: `The AI reported ${m.duration_value} ${m.duration_unit ?? "days"}, which is not in this medicine's dictation (symptom duration is not medication duration)` });
    return null;
  }
  return m.duration_unit === "weeks" ? m.duration_value * 7 : m.duration_value;
}

/** Explicit slot pattern ("1-0-1") becomes the frequency, only if those exact digits were dictated. */
function patternFrom(m: ExtractedMedicine, evidence: string, clarify: Clarification[]): string | null {
  if (!m.dose_pattern) return null;
  const label = slotLabel(m.dose_pattern);
  const digits = m.dose_pattern.replace(/\s+/g, "");
  if (!label || !evidence.replace(/\s+/g, "").includes(digits)) { clarify.push({ field: "frequency", literal: m.dose_pattern, reason: "Dose pattern not found in the dictation" }); return null; }
  return label;
}

/** Plain schema view of an extraction (used by the API route for contract validation). */
export function extractionToDraft(e: Extraction) {
  return DraftSchema.parse({
    diagnosis: composeDiagnosis(e),
    medicines: e.medicines.map((m) => {
      const unit = m.unit_type && m.unit_type !== "other" ? m.unit_type : null;
      const frac = m.units_per_dose !== null ? parseQuantity(String(m.units_per_dose)) : null;
      return {
        name: m.name, strength: m.strength,
        dose: frac && unit ? formatDose(frac, unit) : null,
        frequency: (m.dose_pattern && slotLabel(m.dose_pattern)) || m.frequency,
        timing: m.timing,
        duration_days: m.duration_value && m.duration_unit !== "months" ? (m.duration_unit === "weeks" ? m.duration_value * 7 : m.duration_value) : null,
      };
    }),
    advice: e.advice,
    follow_up_days: e.follow_up_days,
  });
}

/**
 * Convert a validated AI extraction into review state, applying the same anti-fabrication
 * guards as the local parser. Nothing here can confirm a prescription.
 */
export function fromExtraction(raw: unknown, transcript: string, model: string): ParseResult {
  const e = ExtractionSchema.parse(raw);
  const haystack = norm(transcript);
  const inTranscript = (s: string | null | undefined) => !!s && norm(s).length > 0 && haystack.includes(norm(s));
  const notes: string[] = ["Draft prepared by AI from the dictation. Verify every field against the transcript."];
  void model;
  const medicines: DraftMedicine[] = [];

  for (const m of e.medicines) {
    // Traceability: the medicine must have been spoken. Otherwise it is discarded, never shown as prescribed.
    if (!inTranscript(m.name_as_spoken) && !inTranscript(m.name)) {
      notes.push(`The AI returned "${m.name ?? m.name_as_spoken ?? "unnamed medicine"}", which could not be found in the transcript. It was discarded — add it manually if it was dictated.`);
      continue;
    }
    const entry = m.name ? lookupExact(m.name) ?? lookupExact(m.name.split(/\s+/)[0]) : null; // exact only — no fuzzy substitution
    const clarify: Clarification[] = [];
    const medNotes: string[] = [];
    const literal = m.source_text || m.name_as_spoken || "";

    // Compare names only: the model sometimes includes the spoken strength ("Paracetamol 650") in name_as_spoken.
    const spokenName = m.name_as_spoken ? norm(m.name_as_spoken).replace(/\s*\d[\d./]*\s*(mg|mcg|g|ml|gm)?\b.*$/, "").trim() : "";
    if (m.name_as_spoken && m.name && spokenName !== norm(m.name)) {
      if (!/[\u0900-\u097F]/.test(m.name_as_spoken)) {
        // Same script, different spelling = the model changed the name. Doctor must explicitly accept it.
        clarify.push({ field: "name", literal: m.name_as_spoken, reason: `The AI changed the spoken name "${m.name_as_spoken}" to "${m.name}"` });
      } else medNotes.push(`Heard as "${m.name_as_spoken}".`);
    }

    // Strength: keep spoken units; a bare number only gains a unit from the catalog, with a note.
    let strength = m.strength?.trim() || (m.strength_value !== null && m.strength_unit ? `${m.strength_value} ${m.strength_unit}` : null);
    if (strength && /^\d+(\.\d+)?(\/\d+)?$/.test(strength)) {
      const fromCatalog = entry?.strengths.find((s) => s.split(" ")[0] === strength);
      if (fromCatalog) { medNotes.push(`Unit not spoken; "${strength}" matched demo catalog strength ${fromCatalog}. Verify.`); strength = fromCatalog; }
      else { clarify.push({ field: "strength", literal: strength, reason: "Number spoken without a unit and not in the demo catalog" }); strength = null; }
    }

    // Units per dose / duration / slot pattern: separate fields, each traced to THIS medicine's spoken text.
    const dose = doseFrom(m, literal, medNotes, clarify);
    const duration = durationFrom(m, literal, clarify);
    const pattern = patternFrom(m, literal, clarify);

    // Frequency / timing must map to the standard list, or stay as a clarification with the literal words.
    const sos = FREQUENCIES.find((f) => f.code === "SOS")!;
    const freqKnown = FREQUENCIES.find((f) => f.label === m.frequency) ?? (m.as_needed && !m.frequency ? sos : undefined);
    if (m.frequency && !freqKnown && !pattern) clarify.push({ field: "frequency", literal: m.frequency, reason: "Frequency not in the standard list" });
    if (pattern && freqKnown && freqKnown.code !== "SOS") medNotes.push(`Dose pattern ${m.dose_pattern} was dictated; it is used as the frequency.`);
    const timingKnown = TIMINGS.find((t) => t.label === m.timing);
    if (m.timing && !timingKnown) clarify.push({ field: "timing", literal: m.timing, reason: "Food timing not in the standard list" });

    // AI uncertainty is only raised when the deterministic reading of THIS medicine's words does not confirm the value.
    // ("ek goli" -> 1 tablet confirms the dose; asking again would be a redundant question.)
    const confirmedBySpeech: Record<string, boolean> = {
      dose: !!dose && detectDose(literal) === dose,
      duration_days: duration !== null && parseDuration(literal) === duration,
      frequency: !!(pattern ?? freqKnown) && FREQUENCIES.some((f) => f.label === (freqKnown?.label ?? "") && f.patterns.some((p) => p.test(literal))),
      timing: !!timingKnown && timingKnown.patterns.some((p) => p.test(literal)),
    };
    for (const f of m.uncertain_fields) {
      if (clarify.some((c) => c.field === f)) continue;
      if (confirmedBySpeech[f]) { medNotes.push(`AI was unsure of ${f.replace("_days", "")}, but the dictated words confirm it.`); continue; }
      clarify.push({ field: f, literal: literal || "—", reason: "AI marked this as uncertain" });
    }

    // Dosage form: a model-reported form must be traceable to a spoken form word; otherwise the form is resolved from
    // the spoken words / verified product in refreshMatch -> applyForm (never invented).
    const spokenForms = formsSpoken(literal).map((f) => f.form as string);
    if (m.dosage_form && m.dosage_form !== "other" && spokenForms.length && !spokenForms.includes(m.dosage_form))
      medNotes.push(`The AI reported "${m.dosage_form}", but the dictation says ${spokenForms.join(" / ")}; the dictated form is used.`);
    else if (m.dosage_form && m.dosage_form !== "other" && !spokenForms.length)
      medNotes.push(`The AI reported "${m.dosage_form}", which was not dictated; it was not recorded.`);

    const route = m.route && /oral|mouth|muh|munh|sublingual|jeebh|मुँह|मुंह|जीभ/i.test(literal) ? m.route : null;
    if (m.route && !route) medNotes.push(`Route "${m.route}" was not found in the dictation and was not recorded.`);
    void entry;
    medicines.push(refreshMatch({
      id: uid(),
      name: m.name?.trim() || m.name_as_spoken?.trim() || null,
      strength,
      dose,
      frequency: pattern ?? (freqKnown ? freqKnown.label : null),
      timing: timingKnown ? timingKnown.label : null,
      duration_days: duration,
      catalogId: null,
      nameVerified: false,
      spoken: literal,
      clarify,
      notes: medNotes,
      dosageForm: null,
      dosageFormSource: "unresolved",
      route,
      match: { spokenName: m.name_as_spoken?.trim() || m.name?.trim() || "", selected: null, decision: "pending", rejected: [] },
    }));
  }

  if (e.detected_languages.length) notes.push(`Detected language(s): ${e.detected_languages.join(", ")}.`);
  if (e.ignored_background.length) notes.push(`Ignored as unrelated to the prescription: ${e.ignored_background.map((s) => `"${s}"`).join("; ")}.`);
  if (isEmptyExtraction(e)) notes.push("The AI found no prescription content in this transcript. Nothing was invented — add details manually if they were dictated.");
  medicines.forEach((m) => { if (!catalogById(m.catalogId) && m.name) m.notes.push("Not an exact catalogue match — choose a candidate or verify the name as spoken."); });

  const result: ParseResult = {
    draft: { diagnosis: composeDiagnosis(e), medicines, advice: e.advice, follow_up_days: e.follow_up_days },
    unplaced: e.unplaced,
    notes,
  };
  return result;
}
