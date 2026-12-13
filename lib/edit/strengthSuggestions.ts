import { medicineById, fmtStrength, BRANDS, ingredientById, type DosageForm, type Product, type SourceRef, type Unit } from "../medicines/registry";
import { resolveForm } from "../medicines/form";
import { viewMatch } from "../medicines/draftMatch";
import type { DraftMedicine } from "../types";

/**
 * Missing-strength catalogue suggestions (parchi-ai-q8e).
 *
 * When a strength was NOT dictated, list every documented strength of the EXACT verified medicine (ingredient combination),
 * in the dosage form the line is in, from the verified registry only — lowest comparable strength first. This is a list of
 * documented products, never a recommendation: nothing is written to the draft until the doctor picks one (or types one).
 * Different dosage forms, ingredient combinations and units that cannot be compared are never mixed. Strengths are never invented.
 */
export const SUGGESTION_LABEL = "Catalogue suggestion, doctor confirmation required";
export const NEEDS_DOCTOR_LABEL = "Strength needs doctor confirmation";

export interface StrengthEntry {
  strengths: { ingredientId: string; value: number; unit: Unit }[];
  form: DosageForm | null;
  release?: string;
  source: SourceRef;
}
export interface StrengthOption {
  /** Text written to `strength` when the doctor selects this option (documented units kept as listed, e.g. "650 mg", "400 mg + 325 mg"). */
  value: string;
  label: string;
  form: DosageForm | null;
  sources: SourceRef[];
}
export interface StrengthSuggestions {
  /** options: pick-list available · needs_doctor: nothing compatible and verified · not_applicable: a strength is already set. */
  status: "options" | "needs_doctor" | "not_applicable";
  /** Shown above the options ("Catalogue suggestion, doctor confirmation required") or as the fallback ("Strength needs doctor confirmation"). */
  label: string | null;
  reason: string | null;
  identity: string | null;
  options: StrengthOption[];
}

/** mg per unit for mass units; anything else is not comparable. */
const MG: Record<string, number> = { mg: 1, mcg: 0.001, g: 1000 };
const toMg = (e: { value: number; unit: string }): number | null => (e.unit in MG ? e.value * MG[e.unit] : null);

/**
 * Pure: keep only entries comparable with the identity (same ingredients in the same order, mass units only, same form and
 * release), merge exact duplicates (their sources are combined) and order lowest-first by comparable amount.
 */
export function rankComparable(entries: StrengthEntry[], ingredientIds: string[], form: string | null): { options: StrengthOption[]; excluded: number } {
  const rows: { mg: number[]; entry: StrengthEntry }[] = [];
  let excluded = 0;
  for (const e of entries) {
    const sameIngredients = e.strengths.length === ingredientIds.length && e.strengths.every((s, i) => s.ingredientId === ingredientIds[i]);
    const mg = e.strengths.map(toMg);
    if ((form && e.form !== form) || !sameIngredients || mg.some((v) => v === null)) { excluded++; continue; }
    rows.push({ mg: mg as number[], entry: e });
  }
  rows.sort((a, b) => { for (let i = 0; i < a.mg.length; i++) if (Math.abs(a.mg[i] - b.mg[i]) > 1e-9) return a.mg[i] - b.mg[i]; return 0; });
  const options: StrengthOption[] = [];
  let last: number[] | null = null;
  for (const r of rows) {
    if (last && last.every((v, i) => Math.abs(v - r.mg[i]) < 1e-9)) {
      const o = options[options.length - 1];
      if (!o.sources.some((s) => s.identifier === r.entry.source.identifier && s.publisher === r.entry.source.publisher)) o.sources.push(r.entry.source);
      continue;
    }
    const label = fmtStrength(r.entry.strengths)!;
    options.push({ value: label, label, form: r.entry.form, sources: [r.entry.source] });
    last = r.mg;
  }
  return { options, excluded };
}

const needs = (reason: string, identity: string | null = null): StrengthSuggestions => ({ status: "needs_doctor", label: NEEDS_DOCTOR_LABEL, reason, identity, options: [] });

export function suggestStrengths(m: Pick<DraftMedicine, "name" | "strength" | "match" | "nameVerified" | "catalogId" | "spoken" | "dose" | "dosageForm" | "dosageFormSource">): StrengthSuggestions {
  if (m.strength && m.strength.trim()) return { status: "not_applicable", label: null, reason: null, identity: null, options: [] };
  const eff = viewMatch(m).effective;
  if (!eff) return needs("The exact verified medicine has not been established yet.");
  const med = medicineById(eff.medicineId);
  if (!med) return needs("The medicine is not in the verified registry.");
  const identity = eff.display;
  const form = resolveForm(m, eff).form;
  if (!form) return needs("The dosage form is not established, and strengths are never compared across forms.", identity);

  // Exact brand product with a documented strength: that is the only documented strength for this identity.
  const brand = eff.brandId ? BRANDS.find((b) => b.id === eff.brandId) : null;
  const entries: StrengthEntry[] = brand?.strengths
    ? [{ strengths: brand.strengths, form: brand.form, source: brand.source }]
    : [
        ...med.products.map((p: Product) => ({ strengths: p.strengths, form: p.form as DosageForm | null, release: p.release, source: p.source })),
        ...BRANDS.filter((b) => b.medicineId === med.id && b.strengths).map((b) => ({ strengths: b.strengths!, form: b.form, source: b.source })),
      ];
  const releases = new Set(entries.filter((e) => e.form === form).map((e) => e.release ?? ""));
  if (releases.size > 1) return needs("The registry lists different release formulations for this form; choose the strength yourself.", identity);

  const { options } = rankComparable(entries, med.ingredientIds, form);
  if (!options.length) return needs(`No verified ${form} strength is documented for ${identity}.`, identity);
  return { status: "options", label: SUGGESTION_LABEL, reason: null, identity: `${identity} (${med.ingredientIds.map((i) => ingredientById(i)?.name ?? i).join(" + ")}, ${form})`, options };
}
