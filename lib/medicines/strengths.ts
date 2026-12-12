/**
 * Missing-strength suggestions from the VERIFIED catalogue only.
 *
 * Shown as selectable options, lowest comparable strength first, labelled as catalogue suggestions that need the
 * doctor's confirmation. Nothing here ever writes a strength: the lowest strength is not a clinical recommendation.
 * Strengths are compared only within ONE exact medicine identity (same ingredient combination), ONE dosage form and
 * ONE unit representation. Undocumented strengths are never invented.
 */
import type { DraftMedicine } from "../types";
import type { MatchCandidate } from "./match";
import { brandById, knownStrengths, medicineById, type SourceRef } from "./registry";

export const STRENGTH_SUGGESTION_LABEL = "Catalogue suggestion, doctor confirmation required";
export const STRENGTH_NEEDS_DOCTOR = "Strength needs doctor confirmation.";

export interface StrengthOption { label: string; value: string; sources: SourceRef[] }
export interface StrengthSuggestions { options: StrengthOption[]; reason: string | null }

/** "400 mg + 325 mg" -> { values: [400, 325], signature: "mg+mg" }; null if not a plain documented strength. */
function parse(label: string): { values: number[]; signature: string } | null {
  const parts = label.split("+").map((p) => /^\s*(\d+(?:\.\d+)?)\s*(mg|mcg|g)\s*$/.exec(p));
  if (parts.some((p) => !p)) return null;
  return { values: parts.map((p) => parseFloat(p![1])), signature: parts.map((p) => p![2]).join("+") };
}

export function strengthSuggestions(m: Pick<DraftMedicine, "dosageForm">, candidate: MatchCandidate | null): StrengthSuggestions {
  if (!candidate) return { options: [], reason: `${STRENGTH_NEEDS_DOCTOR} The exact medicine is not identified in the verified catalogue.` };
  const med = medicineById(candidate.medicineId);
  if (!med) return { options: [], reason: STRENGTH_NEEDS_DOCTOR };

  // An exact brand product documents its own strength: that is the only comparable option.
  const brand = brandById(candidate.brandId);
  let entries = brand?.strengths
    ? [{ label: brand.strengths.map((s) => `${s.value} ${s.unit}`).join(" + "), form: brand.form, source: brand.source }]
    : knownStrengths(med.id);
  if (!entries.length) return { options: [], reason: `${STRENGTH_NEEDS_DOCTOR} No verified strength is documented for ${med.name}.` };

  // Never compare across dosage forms; never assume one when the doctor has not established it.
  const forms = [...new Set(entries.map((e) => e.form))];
  if (m.dosageForm) entries = entries.filter((e) => e.form === m.dosageForm);
  else if (forms.length !== 1 || !brand) {
    return { options: [], reason: `Confirm the dosage form first — verified strengths for ${med.name} are listed per formulation.` };
  }
  if (!entries.length) return { options: [], reason: `${STRENGTH_NEEDS_DOCTOR} No verified ${m.dosageForm} strength is documented for ${med.name}.` };

  // Never compare across unit representations: keep the most common one.
  const parsed = entries.map((e) => ({ ...e, p: parse(e.label) })).filter((e) => e.p);
  const counts = new Map<string, number>();
  for (const e of parsed) counts.set(e.p!.signature, (counts.get(e.p!.signature) ?? 0) + 1);
  const signature = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const comparable = parsed.filter((e) => e.p!.signature === signature);
  if (!comparable.length) return { options: [], reason: STRENGTH_NEEDS_DOCTOR };

  const byLabel = new Map<string, StrengthOption & { values: number[] }>();
  for (const e of comparable) {
    const prev = byLabel.get(e.label);
    if (prev) prev.sources.push(e.source);
    else byLabel.set(e.label, { label: e.label, value: e.label, sources: [e.source], values: e.p!.values });
  }
  const options = [...byLabel.values()]
    .sort((a, b) => { for (let i = 0; i < Math.max(a.values.length, b.values.length); i++) { const d = (a.values[i] ?? 0) - (b.values[i] ?? 0); if (d) return d; } return 0; })
    .map(({ label, value, sources }) => ({ label, value, sources }));
  return { options, reason: null };
}
