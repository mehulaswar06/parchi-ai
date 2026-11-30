import { z } from "zod";
import { lookupExact, catalogById } from "../catalog";
import { uid, type ParseResult } from "../parser";
import { DraftSchema } from "../schema";
import type { Clarification, DraftMedicine } from "../types";
import { FREQUENCIES, TIMINGS } from "../vocab";

/**
 * What the AI model must return. A superset of the public draft schema:
 * extra fields carry traceability and uncertainty metadata used only during review.
 */
export const UNCERTAIN_FIELDS = ["name", "strength", "dose", "frequency", "timing", "duration_days"] as const;

export const ExtractedMedicineSchema = z.object({
  name: z.string().nullable(),
  name_as_spoken: z.string().nullable(),
  strength: z.string().nullable(),
  dose: z.string().nullable(),
  frequency: z.string().nullable(),
  timing: z.string().nullable(),
  duration_days: z.number().int().positive().nullable(),
  source_text: z.string(),
  uncertain_fields: z.array(z.enum(UNCERTAIN_FIELDS)),
});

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

/** Plain schema view of an extraction (used by the API route for contract validation). */
export function extractionToDraft(e: Extraction) {
  return DraftSchema.parse({
    diagnosis: composeDiagnosis(e),
    medicines: e.medicines.map(({ name, strength, dose, frequency, timing, duration_days }) => ({ name, strength, dose, frequency, timing, duration_days })),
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
    let strength = m.strength?.trim() || null;
    if (strength && /^\d+(\.\d+)?(\/\d+)?$/.test(strength)) {
      const fromCatalog = entry?.strengths.find((s) => s.split(" ")[0] === strength);
      if (fromCatalog) { medNotes.push(`Unit not spoken; "${strength}" matched demo catalog strength ${fromCatalog}. Verify.`); strength = fromCatalog; }
      else { clarify.push({ field: "strength", literal: strength, reason: "Number spoken without a unit and not in the demo catalog" }); strength = null; }
    }

    // Dose must never be derived from strength.
    let dose = m.dose?.trim() || null;
    if (dose && m.strength && norm(dose) === norm(m.strength)) { dose = null; medNotes.push("Dose looked like a copy of strength; cleared for manual entry."); }

    // Frequency / timing must map to the standard list, or stay as a clarification with the literal words.
    const freqKnown = FREQUENCIES.find((f) => f.label === m.frequency);
    if (m.frequency && !freqKnown) clarify.push({ field: "frequency", literal: m.frequency, reason: "Frequency not in the standard list" });
    const timingKnown = TIMINGS.find((t) => t.label === m.timing);
    if (m.timing && !timingKnown) clarify.push({ field: "timing", literal: m.timing, reason: "Food timing not in the standard list" });

    for (const f of m.uncertain_fields) {
      if (clarify.some((c) => c.field === f)) continue;
      clarify.push({ field: f, literal: literal || "—", reason: "AI marked this as uncertain" });
    }

    medicines.push({
      id: uid(),
      name: m.name?.trim() || m.name_as_spoken?.trim() || null,
      strength,
      dose,
      frequency: freqKnown ? freqKnown.label : null,
      timing: timingKnown ? timingKnown.label : null,
      duration_days: m.duration_days,
      catalogId: entry?.id ?? null,
      nameVerified: false,
      spoken: literal,
      clarify,
      notes: medNotes,
    });
  }

  if (e.detected_languages.length) notes.push(`Detected language(s): ${e.detected_languages.join(", ")}.`);
  if (e.ignored_background.length) notes.push(`Ignored as unrelated to the prescription: ${e.ignored_background.map((s) => `"${s}"`).join("; ")}.`);
  if (isEmptyExtraction(e)) notes.push("The AI found no prescription content in this transcript. Nothing was invented — add details manually if they were dictated.");
  medicines.forEach((m) => { if (!catalogById(m.catalogId) && m.name) m.notes.push("Not in demo catalog — verify the name as spoken."); });

  const result: ParseResult = {
    draft: { diagnosis: composeDiagnosis(e), medicines, advice: e.advice, follow_up_days: e.follow_up_days },
    unplaced: e.unplaced,
    notes,
  };
  return result;
}
