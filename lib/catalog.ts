/**
 * Compatibility facade over the source-attributed medicine registry (lib/medicines/registry.ts).
 * It is a name/identity-recognition aid only: it carries no dose thresholds, contraindications,
 * allergy or interaction data. See lib/medicines/match.ts for the matching rules.
 */
import { BRANDS, INGREDIENTS, MEDICINES, ingredientById, knownStrengths, medicineById, type DosageForm } from "./medicines/registry";
import { matchMedicine, normalizeName } from "./medicines/match";

export interface CatalogEntry {
  id: string;
  name: string; // generic display name
  aliases: string[]; // manufacturer-verified brand names
  ingredients: string[]; // ingredient ids (lower-case)
  strengths: string[]; // catalogued strengths with source evidence
  form: DosageForm | null;
}

const toEntry = (id: string): CatalogEntry | null => {
  const m = medicineById(id);
  if (!m) return null;
  const forms = [...new Set([...m.products.map((p) => p.form), ...BRANDS.filter((b) => b.medicineId === id && b.form).map((b) => b.form!)])];
  return {
    id: m.id, name: m.name,
    aliases: BRANDS.filter((b) => b.medicineId === id).map((b) => b.name),
    ingredients: [...m.ingredientIds],
    strengths: [...new Set(knownStrengths(id).map((k) => k.label))],
    form: forms.length === 1 ? forms[0] : null,
  };
};

export const CATALOG: CatalogEntry[] = MEDICINES.map((m) => toEntry(m.id)!);
export const catalogById = (id: string | null | undefined) => (id ? CATALOG.find((c) => c.id === id) ?? null : null);

/** Exact generic or verified-brand match only (never fuzzy). */
export function lookupExact(word: string): CatalogEntry | null {
  const r = matchMedicine(word);
  return r.status === "matched" ? catalogById(r.candidates[0].medicineId) : null;
}

// ------------------------------------------------------------------ mentions in free text

const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[\\s-]+");
/** Everything that can name a medicine in dictation: generic names, synonyms, verified brand terms, brand families, spoken variants. */
const TERMS = [...new Set([
  ...MEDICINES.map((m) => m.name).filter((n) => !n.includes("+")),
  ...INGREDIENTS.flatMap((i) => (MEDICINES.some((m) => m.ingredientIds.length === 1 && m.ingredientIds[0] === i.id) ? [i.name, ...i.synonyms, ...i.spokenVariants] : [])),
  ...BRANDS.flatMap((b) => [...b.terms, b.family]),
].map((t) => normalizeName(t)).filter((t) => t.length >= 3))].sort((a, b) => b.length - a.length);
const MENTION_RE = new RegExp(`(?<![\\p{L}\\p{N}])(${TERMS.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "giu");

/** Every medicine mention in a sentence (longest term wins at a position). */
export function findMentions(text: string): { spoken: string; index: number }[] {
  const out: { spoken: string; index: number }[] = [];
  MENTION_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = MENTION_RE.exec(text))) out.push({ spoken: m[0], index: m.index });
  return out;
}

/** First medicine mentioned in free text (entry is null when the mention is ambiguous, e.g. a bare brand family). */
export function findInText(text: string): { entry: CatalogEntry | null; spoken: string; index: number } | null {
  const first = findMentions(text)[0];
  return first ? { entry: lookupExact(first.spoken), spoken: first.spoken, index: first.index } : null;
}

/** Fuzzy SUGGESTIONS only. Callers must never substitute these automatically. */
export function suggest(word: string, limit = 3): { entry: CatalogEntry; term: string; distance: number }[] {
  const r = matchMedicine(word);
  if (r.status === "matched") return [];
  return r.candidates.slice(0, limit).flatMap((c) => {
    const entry = catalogById(c.medicineId);
    return entry ? [{ entry, term: c.display, distance: c.distance ?? 0 }] : [];
  });
}

/** Return ingredient -> medicine indexes for any ingredient that appears in more than one line. */
export function duplicateIngredients(catalogIds: (string | null)[]): { ingredient: string; indexes: number[] }[] {
  const map = new Map<string, number[]>();
  catalogIds.forEach((id, i) => {
    medicineById(id)?.ingredientIds.forEach((ing) => map.set(ing, [...(map.get(ing) ?? []), i]));
  });
  return [...map.entries()].filter(([, idx]) => idx.length > 1).map(([ingredient, indexes]) => ({ ingredient: ingredientById(ingredient)?.name.toLowerCase() ?? ingredient, indexes }));
}
