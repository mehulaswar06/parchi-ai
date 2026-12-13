import { z } from "zod";
import { lookupExact } from "../catalog";
import { parseDose, slotLabel } from "../medicines/quantity";
import { COUNTABLE_FORMS, DOSAGE_FORMS, formFromDose } from "../medicines/form";
import type { DraftMedicine } from "../types";
import type { CorrectionResult } from "../correction";
import type { DraftState } from "../types";
import { FREQUENCIES, TIMINGS, toNumber } from "../vocab";

/** What Gemini returns for a spoken correction. Exactly one field of one line, or a clarification. */
export const CORRECTION_FIELDS = ["name", "strength", "dose", "dosage_form", "frequency", "timing", "duration_days", "follow_up_days"] as const;

export const AiCorrectionSchema = z.object({
  status: z.enum(["change", "clarify", "no_change_found"]),
  medicine_id: z.string().nullable(),
  field: z.enum(CORRECTION_FIELDS).nullable(),
  new_value: z.string().nullable(),
  stated_previous_value: z.string().nullable(),
  evidence: z.string().nullable(),
  clarification_question: z.string().nullable(),
});
export type AiCorrection = z.infer<typeof AiCorrectionSchema>;

/**
 * parchi-ai-cqg: what Gemini returns for an utterance is an ARRAY of edit operations (one per distinct edit heard).
 * Every one is only a PROPOSAL: lib/edit/aiOperations.ts re-validates each against the current draft before anything is previewed.
 */
export const AiProposedMedicineSchema = z.object({
  name: z.string().nullable().default(null),
  strength: z.string().nullable().default(null),
  dose: z.string().nullable().default(null),
  dosage_form: z.string().nullable().default(null),
  frequency: z.string().nullable().default(null),
  timing: z.string().nullable().default(null),
  duration_days: z.number().int().nullable().default(null),
});
export const AiEditOperationSchema = z.object({
  operation: z.enum(["ADD_MEDICINE", "UPDATE_MEDICINE", "REMOVE_MEDICINE", "CLARIFY_FIELD"]),
  /** Existing draft line id (UPDATE / REMOVE / CLARIFY). Null for ADD_MEDICINE and for follow_up_days. */
  medicine_id: z.string().max(64).nullable(),
  /** ADD_MEDICINE only. */
  medicine: AiProposedMedicineSchema.nullable().default(null),
  /** UPDATE_MEDICINE only: every field the doctor changed for that ONE medicine in this part of the utterance. */
  changes: z.array(z.object({ field: z.enum(CORRECTION_FIELDS), new_value: z.string(), stated_previous_value: z.string().nullable().default(null) })).max(6).default([]),
  /** Exact span of the utterance this operation comes from (same script and spelling). */
  evidence: z.string().max(500),
  clarification_question: z.string().max(300).nullable().default(null),
});
export type AiEditOperation = z.output<typeof AiEditOperationSchema>;
export const MAX_AI_OPERATIONS = 8;
export const AiEditOperationsSchema = z.array(AiEditOperationSchema).max(MAX_AI_OPERATIONS);

/** The only draft data sent to Gemini: medicine lines + follow-up. No patient details. */
export const correctionContext = (d: DraftState) => ({
  medicines: d.medicines.map(({ id, name, strength, dose, dosageForm, frequency, timing, duration_days }) => ({ id, name, strength, dose, dosage_form: dosageForm ?? null, frequency, timing, duration_days })),
  follow_up_days: d.follow_up_days,
});

const LABEL: Record<(typeof CORRECTION_FIELDS)[number], string> = {
  name: "Medicine name", strength: "Strength", dose: "Units per dose", dosage_form: "Dosage form", frequency: "Frequency", timing: "Food timing", duration_days: "Duration", follow_up_days: "Follow-up",
};
const norm = (s: string) => s.normalize("NFC").toLowerCase().replace(/[\s.,;:!?।'"“”‘’()-]+/g, " ").trim();
const fmt = (v: unknown, field: string) => (v === null || v === undefined || v === "" ? "—" : field === "duration_days" || field === "follow_up_days" ? `${v} days` : String(v));
const asInt = (s: string | null) => {
  if (!s) return null;
  const digits = s.match(/\d+/)?.[0];
  const n = digits ? parseInt(digits, 10) : toNumber(s.trim().split(/\s+/)[0]);
  return n && n > 0 && n <= 365 ? n : null;
};

/**
 * Deterministically validate Gemini's proposal against the CURRENT draft.
 * Gemini can only propose; this decides whether the proposal is safe to preview.
 */
export function resolveAiCorrection(raw: unknown, d: DraftState, transcript: string, model: string): CorrectionResult {
  const base = { source: "gemini" as const, model };
  const parsed = AiCorrectionSchema.safeParse(raw);
  if (!parsed.success) return { ...base, ok: false, error: "Gemini's answer did not match the correction format. Nothing was changed." };
  const c = parsed.data;

  if (c.status === "clarify") return { ...base, ok: false, clarify: true, error: c.clarification_question || "Please say which medicine and which field you want to change." };
  if (c.status === "no_change_found" || !c.field) return { ...base, ok: false, error: "No specific correction was found in what was said. Name the medicine and the new value." };
  if (!c.evidence || !norm(transcript).includes(norm(c.evidence)))
    return { ...base, ok: false, error: "Gemini's proposed change could not be traced to the spoken correction. Nothing was changed." };

  const field = c.field;
  const med = field === "follow_up_days" ? null : d.medicines.find((m) => m.id === c.medicine_id);
  if (field !== "follow_up_days" && !med)
    return { ...base, ok: false, clarify: true, error: "Which medicine should change? The correction did not clearly match one line in the draft." };
  const current = field === "follow_up_days" ? d.follow_up_days : field === "dosage_form" ? med!.dosageForm ?? null : med![field];
  const medName = med?.name ?? "Follow-up";

  let value: string | number | null;
  switch (field) {
    case "duration_days":
    case "follow_up_days": {
      value = asInt(c.new_value);
      if (value === null) return { ...base, ok: false, clarify: true, error: `How many days for ${field === "follow_up_days" ? "follow-up" : medName}? The new number was not clear.` };
      const stated = asInt(c.stated_previous_value);
      if (stated !== null && current !== null && stated !== current)
        return { ...base, ok: false, clarify: true, error: `You said ${stated} days, but the draft shows ${fmt(current, field)} for ${medName}. Nothing was changed — please check.` };
      break;
    }
    case "frequency": {
      const f = FREQUENCIES.find((x) => x.label === c.new_value)?.label ?? (c.new_value ? slotLabel(c.new_value) : null);
      if (!f) return { ...base, ok: false, clarify: true, error: `The new frequency for ${medName} was not one of the standard options. Please say it again (e.g. "din mein ek baar").` };
      value = f;
      break;
    }
    case "timing": {
      const t = TIMINGS.find((x) => x.label === c.new_value);
      if (!t) return { ...base, ok: false, clarify: true, error: `The new food timing for ${medName} was not clear (after food / before food / empty stomach / with food).` };
      value = t.label;
      break;
    }
    case "strength": {
      const v = c.new_value?.trim() ?? "";
      if (!/\d/.test(v)) return { ...base, ok: false, clarify: true, error: `What is the new strength for ${medName}?` };
      if (/^\d+(\.\d+)?$/.test(v)) {
        const cat = lookupExact(med!.name ?? "")?.strengths.find((s) => s.split(" ")[0] === v);
        if (!cat) return { ...base, ok: false, clarify: true, error: `Strength "${v}" has no unit and isn't in the demo catalog for ${medName}. Say the unit (e.g. "${v} mg").` };
        value = cat;
      } else value = v;
      break;
    }
    case "dosage_form": {
      const f = DOSAGE_FORMS.find((x) => x === c.new_value?.trim().toLowerCase());
      if (!f) return { ...base, ok: false, clarify: true, error: `Which form for ${medName}: tablet, syrup or another form?` };
      value = f;
      break;
    }
    case "dose": {
      const v = c.new_value?.trim() ?? "";
      const pd = parseDose(v);
      if (!pd?.qty || !pd.unit) return { ...base, ok: false, clarify: true, error: `The units per dose for ${medName} was not clear (e.g. "1 tablet", "½ tablet", "5 ml").` };
      value = v;
      break;
    }
    default: {
      value = c.new_value?.trim() || null;
      if (!value) return { ...base, ok: false, clarify: true, error: `What should the new ${LABEL[field].toLowerCase()} be for ${medName}?` };
    }
  }

  if (norm(String(current ?? "")) === norm(String(value))) return { ...base, ok: false, error: `${medName} ${LABEL[field].toLowerCase()} is already ${fmt(value, field)}. Nothing to change.` };
  return {
    ...base, ok: true, medId: med?.id ?? null, medName, field: field === "dosage_form" ? "dosageForm" : field, fieldLabel: LABEL[field], related: relatedFor(med, field, value),
    before: fmt(current, field), after: fmt(value, field), value, evidence: c.evidence,
  };
}

/** Same dependent-field rule as the offline parser: a dose and a form must stay compatible. */
function relatedFor(med: DraftMedicine | null | undefined, field: string, value: unknown) {
  if (!med) return undefined;
  if (field === "dosage_form" && med.dose) {
    const doseForm = formFromDose(med.dose);
    if (doseForm ? doseForm !== value : COUNTABLE_FORMS.includes(String(value)))
      return [{ field: "dose" as const, fieldLabel: "Units per dose", before: med.dose, after: "— (re-enter for the new form)", value: null }];
  }
  if (field === "dose") {
    const f = formFromDose(String(value));
    if (f && med.dosageForm && f !== med.dosageForm) return [{ field: "dosageForm" as const, fieldLabel: "Dosage form", before: med.dosageForm, after: f, value: f }];
  }
  return undefined;
}
