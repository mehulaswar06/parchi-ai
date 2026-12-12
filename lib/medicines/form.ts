/**
 * Dosage-form resolution with explicit provenance.
 *
 *   explicitly_dictated          a form word ("goli", "syrup", "कैप्सूल") or a dose unit that IS a form ("ek goli" = tablet) was spoken
 *   verified_catalogue_inference the exact identified product (a manufacturer-documented brand product) documents ONE form.
 *                                This is only a PROPOSAL: it becomes approved when the doctor confirms that catalogue match.
 *   doctor_selected              the doctor chose the form (or entered a dose whose unit establishes it)
 *   unresolved                   none of the above — ask once in review
 *
 * Never inferred from popularity. Generic names are NOT used for inference: the registry lists only the oral-solid
 * Jan Aushadhi products, so it cannot prove that a generic+strength exists in just one form (e.g. paracetamol has drops,
 * suspensions and infusions too). Bare "Paracetamol" therefore stays unresolved unless the form or a form-unit was spoken.
 */
import type { DraftMedicine } from "../types";
import type { MatchCandidate } from "./match";
import { parseDose } from "./quantity";

export const DOSAGE_FORMS = ["tablet", "capsule", "syrup", "suspension", "oral liquid", "drops", "injection", "sachet", "powder"] as const;
export type DosageFormName = (typeof DOSAGE_FORMS)[number];
export type FormSource = "explicitly_dictated" | "verified_catalogue_inference" | "doctor_selected" | "unresolved";
export const LIQUID_FORMS: string[] = ["syrup", "suspension", "oral liquid", "drops"];
export const COUNTABLE_FORMS: string[] = ["tablet", "capsule"];

/** Spoken form words → form. Hindi, Hinglish, English and Devanagari. Order: more specific first. */
const FORM_WORDS: [RegExp, DosageFormName][] = [
  [/\b(goli|goliyan|golis|tablets?|tabs?)\b|गोली|गोलियाँ|गोलियां|टैबलेट|टेबलेट/i, "tablet"],
  [/\b(capsules?|caps?)\b|कैप्सूल/i, "capsule"],
  [/\bsuspension\b|सस्पेंशन/i, "suspension"],
  [/\b(syrup|sirap)\b|सिरप/i, "syrup"],
  [/\b(drops|boondein)\b|ड्रॉप्स|ड्रोप्स|बूंदें/i, "drops"],
  [/\b(oral\s+)?liquid\b/i, "oral liquid"],
  [/\binjection\b|इंजेक्शन/i, "injection"],
  [/\b(sachets?|packets?)\b|पाउच/i, "sachet"],
  [/\bpowder\b|पाउडर/i, "powder"],
];

/** Every distinct form word spoken in a text (with the literal that established it). */
export function formsSpoken(text: string | null | undefined): { form: DosageFormName; literal: string }[] {
  if (!text) return [];
  const out: { form: DosageFormName; literal: string }[] = [];
  for (const [re, form] of FORM_WORDS) {
    const m = re.exec(text);
    if (m && !out.some((o) => o.form === form)) out.push({ form, literal: m[0] });
  }
  return out;
}

/** The dose unit establishes the form only for countable units ("1 tablet" → tablet). "5 ml" is liquid but not WHICH liquid. */
export function formFromDose(dose: string | null | undefined): DosageFormName | null {
  const d = parseDose(dose);
  return d?.unit === "tablet" || d?.unit === "capsule" ? d.unit : null;
}
export const doseIsVolume = (dose: string | null | undefined) => { const u = parseDose(dose)?.unit; return u === "ml" || u === "teaspoon" || u === "drop"; };

export interface FormResolution {
  form: string | null;
  source: FormSource;
  /** Spoken literal / catalogue product that established the form. */
  evidence: string | null;
  /** Explicit form disagreeing with the identified product's documented form, or two forms spoken. */
  conflict: string | null;
  /** Options to offer when unresolved: documented ones first. */
  options: { form: string; label: string }[];
}

/**
 * Resolve the form for a draft line. A doctor's choice is never overridden; an explicit spoken form is never
 * replaced by the catalogue; a catalogue proposal only comes from the exact identified product.
 */
export function resolveForm(m: Pick<DraftMedicine, "spoken" | "dose" | "dosageForm" | "dosageFormSource">, candidate: MatchCandidate | null): FormResolution {
  const documented = candidate?.brandId && candidate.form ? candidate.form : null;
  const conflictWith = (form: string) => (documented && documented !== form ? `"${form}" was dictated, but ${candidate!.display} is documented as a ${documented} (${candidate!.sources[0]?.publisher ?? "catalogue"}). Check the product or the form.` : null);
  const options = () => {
    const list: { form: string; label: string }[] = [];
    if (documented) list.push({ form: documented, label: `${documented} — documented for ${candidate!.display}` });
    for (const f of ["tablet", "syrup", "capsule", "suspension", "drops"]) if (!list.some((o) => o.form === f)) list.push({ form: f, label: f });
    return list;
  };

  if (m.dosageFormSource === "doctor_selected" && m.dosageForm) return { form: m.dosageForm, source: "doctor_selected", evidence: "selected by the doctor", conflict: conflictWith(m.dosageForm), options: [] };

  const spoken = formsSpoken(m.spoken);
  const fromDose = formFromDose(m.dose);
  const forms = new Set<string>(spoken.map((s) => s.form));
  if (forms.size === 1) {
    const form = [...forms][0];
    return { form, source: "explicitly_dictated", evidence: `“${spoken[0].literal}”`, conflict: conflictWith(form), options: [] };
  }
  if (forms.size > 1) {
    return { form: null, source: "unresolved", evidence: null, conflict: `More than one form was dictated (${spoken.map((s) => `“${s.literal}”`).join(", ")}). Choose one.`, options: options() };
  }
  // A doctor-entered countable dose establishes the form (the doctor made that choice).
  if (fromDose) return { form: fromDose, source: "doctor_selected", evidence: `from the dose “${m.dose}”`, conflict: conflictWith(fromDose), options: [] };
  if (documented && !doseIsVolume(m.dose)) return { form: documented, source: "verified_catalogue_inference", evidence: `${candidate!.display} — ${candidate!.sources[0]?.publisher ?? "verified catalogue"}`, conflict: null, options: [] };
  return { form: null, source: "unresolved", evidence: null, conflict: null, options: options() };
}

/** Write the resolved form onto the line (keeps the doctor's choice; never invents one). */
export function applyForm<T extends DraftMedicine>(m: T, candidate: MatchCandidate | null): T {
  const r = resolveForm(m, candidate);
  return { ...m, dosageForm: r.form, dosageFormSource: r.source };
}

/**
 * Doctor sets the form. A dose whose unit belongs to another form is cleared (never converted), so the doctor
 * re-enters it — e.g. tablet -> syrup clears "1 tablet" instead of turning it into millilitres.
 */
export function setFormByDoctor<T extends DraftMedicine>(m: T, form: string | null): T {
  const doseForm = formFromDose(m.dose);
  const incompatible = !!form && !!m.dose && (doseForm ? doseForm !== form : COUNTABLE_FORMS.includes(form) && doseIsVolume(m.dose));
  return { ...m, dosageForm: form, dosageFormSource: form ? "doctor_selected" : "unresolved", dose: incompatible ? null : m.dose };
}

export const FORM_SOURCE_LABEL: Record<FormSource, string> = {
  explicitly_dictated: "Dictated",
  verified_catalogue_inference: "Proposed from verified catalogue — approved when you confirm the match",
  doctor_selected: "Selected by doctor",
  unresolved: "Not established",
};
