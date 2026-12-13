import {
  BRANDS, INGREDIENTS, MEDICINES, UNMAPPED_FAMILY_VARIANTS,
  brandById, fmtStrength, ingredientById, knownStrengths, medicineById,
  type Brand, type DosageForm, type SourceRef,
} from "./registry";

/**
 * Deterministic medicine matching. Order of evidence:
 *   1. exact generic / ingredient name (incl. official synonyms and exact generic combinations)
 *   2. exact verified brand product (manufacturer-documented)
 *   3. brand family + spoken strength, only when exactly ONE documented composition fits
 *   4. controlled spoken / transcription variants  -> always needs doctor review
 *   5. approximate (edit distance / phonetic key)   -> suggestions only, never auto-selected
 * Anything else is "unknown" and stays as spoken. No LLM confidence is used.
 */

export type MatchKind = "exact_generic" | "verified_brand" | "spoken_variant" | "approximate";
export type MatchStatus = "matched" | "needs_review" | "ambiguous" | "unknown";

export interface MatchCandidate {
  key: string; // stable: brand:<id> or med:<id>
  kind: MatchKind;
  medicineId: string;
  brandId: string | null;
  display: string; // what the doctor sees as the candidate name
  ingredients: string; // "Ibuprofen + Paracetamol"
  strength: string | null; // documented strength(s) of this candidate
  form: DosageForm | null;
  sources: SourceRef[];
  distance?: number;
  note?: string;
}

export interface StrengthCheck {
  status: "not_spoken" | "consistent" | "not_in_catalogue" | "conflict" | "not_checked";
  spoken: string | null;
  known: string[];
  message: string | null;
}

export interface MatchResult {
  spoken: string;
  normalized: string;
  status: MatchStatus;
  candidates: MatchCandidate[];
  strength: StrengthCheck;
  message: string;
}

// ------------------------------------------------------------------ normalisation

/** Case, spacing and punctuation normalisation. Devanagari is preserved. */
export const normalizeName = (s: string) =>
  s.normalize("NFC").toLowerCase().replace(/[‐-―_.,;:()[\]"'“”‘’]+/g, " ").replace(/\s*\+\s*/g, " + ").replace(/\s+/g, " ").trim();

const TAIL_STRENGTH = /\s*(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)*)\s*(mg|mcg|gm|g|ml)?\s*$/i;

/** "Paracetamol 650 mg" -> { name: "paracetamol", strength: "650 mg" } */
export function splitNameStrength(raw: string): { name: string; strength: string | null } {
  const n = normalizeName(raw);
  const m = TAIL_STRENGTH.exec(n);
  if (!m || m.index === 0) return { name: n, strength: null };
  return { name: n.slice(0, m.index).trim(), strength: `${m[1].replace(/\s+/g, "")}${m[2] ? ` ${m[2] === "gm" ? "g" : m[2]}` : ""}` };
}

/** Parse "650 mg", "400/325 mg", "500 mg + 125 mg", "21.8 g" into values in mg (null unit = unit not spoken). */
export function parseStrengthValues(s: string | null | undefined): { values: number[]; unitSpoken: boolean } | null {
  if (!s) return null;
  const parts = s.split(/\+|\/|\band\b/i).map((x) => x.trim()).filter(Boolean);
  const lastUnit = /(mg|mcg|gm|g)\b/i.exec(s)?.[1]?.toLowerCase() ?? null;
  const values: number[] = [];
  for (const part of parts) {
    const m = /(\d+(?:\.\d+)?)\s*(mg|mcg|gm|g)?/i.exec(part);
    if (!m) return null;
    const unit = (m[2] ?? lastUnit ?? "mg").toLowerCase();
    const v = parseFloat(m[1]);
    values.push(unit === "g" || unit === "gm" ? v * 1000 : unit === "mcg" ? v / 1000 : v);
  }
  return values.length ? { values, unitSpoken: !!lastUnit } : null;
}

const sameValues = (a: number[], b: number[]) => a.length === b.length && [...a].sort((x, y) => x - y).every((v, i) => Math.abs(v - [...b].sort((x, y) => x - y)[i]) < 1e-9);

// ------------------------------------------------------------------ lookup tables (built once)

const ingredientLabel = (ids: string[]) => ids.map((id) => ingredientById(id)?.name ?? id).join(" + ");

function medCandidate(medicineId: string, kind: MatchKind, extra: Partial<MatchCandidate> = {}): MatchCandidate {
  const med = medicineById(medicineId)!;
  const ks = knownStrengths(medicineId);
  const ingredientSources: SourceRef[] = med.ingredientIds.flatMap((id) => {
    const ing = ingredientById(id);
    return ing?.rxnorm ? [{ kind: "rxnorm" as const, publisher: "U.S. NLM RxNorm", identifier: `RxCUI ${ing.rxnorm.rxcui} (${ing.rxnorm.name}, IN)`, url: `https://mor.nlm.nih.gov/RxNav/search?searchBy=RXCUI&searchTerm=${ing.rxnorm.rxcui}`, accessed: "2026-12-12" }] : [];
  });
  const forms = [...new Set(med.products.map((p) => p.form))];
  return {
    key: `med:${medicineId}`, kind, medicineId, brandId: null, display: med.name, ingredients: ingredientLabel(med.ingredientIds),
    strength: ks.length ? [...new Set(ks.map((k) => k.label))].join(" · ") : null,
    form: forms.length === 1 ? forms[0] : null,
    sources: [...med.products.map((p) => p.source), ...ingredientSources],
    ...extra,
  };
}

function brandCandidate(b: Brand, kind: MatchKind = "verified_brand", extra: Partial<MatchCandidate> = {}): MatchCandidate {
  const med = medicineById(b.medicineId)!;
  return {
    key: `brand:${b.id}`, kind, medicineId: b.medicineId, brandId: b.id, display: b.name,
    ingredients: ingredientLabel(med.ingredientIds), strength: fmtStrength(b.strengths), form: b.form, sources: [b.source], ...extra,
  };
}

/** Generic names, official synonyms and exact generic combinations -> medicine id. */
const GENERIC = new Map<string, string>();
for (const med of MEDICINES) {
  GENERIC.set(normalizeName(med.name), med.id);
  if (med.ingredientIds.length === 1) {
    const ing = ingredientById(med.ingredientIds[0])!;
    for (const n of [ing.name, ...ing.synonyms]) GENERIC.set(normalizeName(n), med.id);
  }
}
const ingredientTokens = new Map<string, string>(); // normalised name/synonym -> ingredient id
for (const ing of INGREDIENTS) for (const n of [ing.name, ...ing.synonyms]) ingredientTokens.set(normalizeName(n), ing.id);

/** "amoxicillin and clavulanic acid" / "ibuprofen + paracetamol" -> exact combination medicine, if one exists. */
function genericCombination(name: string): string | null {
  const parts = name.split(/\s*(?:\+|\band\b|\bplus\b|&|,)\s*/).map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const ids = parts.map((p) => ingredientTokens.get(p));
  if (ids.some((x) => !x)) return null;
  const set = new Set(ids as string[]);
  return MEDICINES.find((m) => m.ingredientIds.length === set.size && m.ingredientIds.every((i) => set.has(i)))?.id ?? null;
}

const BRAND_TERMS = new Map<string, Brand>();
for (const b of BRANDS) for (const t of b.terms) BRAND_TERMS.set(normalizeName(t), b);
const FAMILIES = new Map<string, Brand[]>();
for (const b of BRANDS) FAMILIES.set(b.family, [...(FAMILIES.get(b.family) ?? []), b]);

const VARIANTS = new Map<string, string>(); // spoken variant -> medicine id (single-ingredient medicine)
for (const ing of INGREDIENTS) {
  const med = MEDICINES.find((m) => m.ingredientIds.length === 1 && m.ingredientIds[0] === ing.id);
  if (med) for (const v of ing.spokenVariants) VARIANTS.set(normalizeName(v), med.id);
}

// ------------------------------------------------------------------ approximate

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

/** Coarse phonetic key for Latin-script transcriptions (ph/f, c/k/s, z/s, y/i, doubled letters). */
export function phoneticKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z]/g, "")
    .replace(/ph/g, "f").replace(/c([eiy])/g, "s$1").replace(/[cq]/g, "k").replace(/x/g, "ks").replace(/z/g, "s").replace(/y/g, "i")
    .replace(/([bcdfgjklmnpqrstvwxz])h/g, "$1").replace(/(.)\1+/g, "$1").replace(/e/g, "i").replace(/o/g, "u");
}

interface Term { term: string; candidate: () => MatchCandidate }
const APPROX_TERMS: Term[] = [
  ...MEDICINES.flatMap((m) => [m.name, ...(m.ingredientIds.length === 1 ? ingredientById(m.ingredientIds[0])!.synonyms : [])].map((t) => ({ term: normalizeName(t), candidate: () => medCandidate(m.id, "approximate") }))),
  ...[...FAMILIES.entries()].map(([fam, brands]) => ({ term: fam, candidate: () => (brands.length === 1 && !UNMAPPED_FAMILY_VARIANTS[fam] ? brandCandidate(brands[0], "approximate") : medCandidate(brands[0].medicineId, "approximate", { key: `family:${fam}`, display: `${brands[0].name.split(" ")[0]} (brand family — choose a product)`, note: "Brand family; specific product must be chosen" })) })),
];

function approximate(name: string): MatchCandidate[] {
  if (name.length < 4 || /[ऀ-ॿ]/.test(name)) return [];
  const key = phoneticKey(name);
  const scored = new Map<string, MatchCandidate & { distance: number }>();
  for (const t of APPROX_TERMS) {
    const d = Math.min(levenshtein(name, t.term), levenshtein(key, phoneticKey(t.term)) + 0.5);
    const threshold = Math.max(1.5, Math.floor(t.term.length * 0.34));
    if (d > threshold) continue;
    const c = t.candidate();
    const prev = scored.get(c.key);
    if (!prev || d < prev.distance) scored.set(c.key, { ...c, distance: d });
  }
  return [...scored.values()].sort((a, b) => a.distance - b.distance).slice(0, 4);
}

// ------------------------------------------------------------------ strength

function checkStrength(candidate: MatchCandidate | null, spoken: string | null): StrengthCheck {
  if (!candidate) return { status: "not_checked", spoken, known: [], message: null };
  const brand = brandById(candidate.brandId);
  const known = brand?.strengths ? [fmtStrength(brand.strengths)!] : [...new Set(knownStrengths(candidate.medicineId).map((k) => k.label))];
  if (!spoken) return { status: "not_spoken", spoken, known, message: null };
  const sv = parseStrengthValues(spoken);
  if (!sv) return { status: "not_in_catalogue", spoken, known, message: `Spoken strength "${spoken}" could not be compared with the catalogue.` };
  const fits = (label: string) => { const kv = parseStrengthValues(label); return !!kv && sameValues(sv.values, kv.values); };
  if (brand?.strengths) {
    return fits(known[0])
      ? { status: "consistent", spoken, known, message: null }
      : { status: "conflict", spoken, known, message: `${brand.name} is documented as ${known[0]}, but "${spoken}" was dictated. Check the product or the strength.` };
  }
  if (known.some(fits)) return { status: "consistent", spoken, known, message: null };
  return { status: "not_in_catalogue", spoken, known, message: known.length ? `${spoken} is not among the catalogued strengths (${known.join(", ")}). Kept as dictated — verify.` : `No catalogued strength to compare for ${candidate.display}. Kept as dictated — verify.` };
}

/** Put the source of the product whose strength was dictated first (e.g. 650 mg -> Jan Aushadhi Drug Code 511). */
function citeMatchingProduct(c: MatchCandidate, spokenStrength: string | null): MatchCandidate {
  const sv = parseStrengthValues(spokenStrength);
  const med = medicineById(c.medicineId);
  if (!sv || !med || c.brandId) return c;
  const fitting = new Set(med.products.filter((p) => sameValues(sv.values, p.strengths.map((x) => (x.unit === "g" ? x.value * 1000 : x.unit === "mcg" ? x.value / 1000 : x.value)))).map((p) => p.source.identifier));
  if (!fitting.size) return c;
  return { ...c, sources: [...c.sources].sort((a, b) => Number(fitting.has(b.identifier)) - Number(fitting.has(a.identifier))) };
}

// ------------------------------------------------------------------ main

export function matchMedicine(spokenName: string, spokenStrength?: string | null, opts: { exclude?: string[] } = {}): MatchResult {
  const spoken = spokenName ?? "";
  const { name, strength: embedded } = splitNameStrength(spoken);
  const normalized = normalizeName(spoken);
  const strengthSpoken = spokenStrength?.trim() || embedded;
  const exclude = new Set(opts.exclude ?? []);
  const keep = (c: MatchCandidate) => !exclude.has(c.key);
  const result = (status: MatchStatus, candidates: MatchCandidate[], message: string, strengthFor: MatchCandidate | null = candidates.length === 1 ? candidates[0] : null): MatchResult =>
    ({ spoken, normalized, status, candidates: candidates.map((c) => citeMatchingProduct(c, strengthSpoken)), strength: checkStrength(strengthFor, strengthSpoken), message });

  if (!name) return result("unknown", [], "No medicine name.");

  // 1. exact verified brand product (term may include the strength, e.g. "dolo 650")
  const brand = BRAND_TERMS.get(normalized) ?? BRAND_TERMS.get(name);
  if (brand) {
    const c = brandCandidate(brand);
    if (keep(c)) {
      const r = result("matched", [c], `Verified brand: ${brand.name} = ${c.ingredients}${c.strength ? ` ${c.strength}` : ""} (per ${brand.source.publisher}).`);
      return r.strength.status === "conflict" ? { ...r, status: "needs_review", message: r.strength.message! } : r;
    }
  }

  // 2. exact generic (single ingredient, synonym or exact combination)
  const genericId = GENERIC.get(name) ?? genericCombination(name);
  if (genericId) {
    const c = medCandidate(genericId, "exact_generic");
    if (keep(c)) return result("matched", [c], `Generic name match: ${c.display}.`);
  }

  // 3. brand family: bare family name, or family + strength
  const familyKey = name.split(" ")[0];
  const family = FAMILIES.get(name) ?? (name.split(" ").length === 1 ? undefined : FAMILIES.get(familyKey));
  if (family) {
    const unmapped = UNMAPPED_FAMILY_VARIANTS[family[0].family] ?? [];
    const sv = parseStrengthValues(strengthSpoken);
    const byStrength = sv ? family.filter((b) => b.strengths && b.strengths.some((x) => sv.values.length === 1 && Math.abs(x.value - sv.values[0]) < 1e-9)) : [];
    const compositions = new Set(byStrength.map((b) => b.medicineId));
    if (byStrength.length && compositions.size === 1 && (byStrength.length === 1 || !unmapped.length)) {
      const c = brandCandidate(byStrength[0], "verified_brand", { note: `Resolved within the ${byStrength[0].name.split(" ")[0]} family by the spoken strength ${strengthSpoken}.` });
      if (keep(c)) return result(byStrength.length === 1 && !unmapped.length ? "matched" : "needs_review", [c], c.note!);
    }
    if (family.length === 1 && !unmapped.length) {
      const c = brandCandidate(family[0]);
      if (keep(c)) return result("matched", [c], `Verified brand: ${family[0].name}.`);
    }
    const cands = family.map((b) => brandCandidate(b)).filter(keep);
    const extra = unmapped.length ? ` Also sold under this name (composition not verified here): ${unmapped.join(", ")}.` : "";
    return result("ambiguous", cands, `"${spoken}" is a brand family with more than one product/composition. Choose the exact product.${extra}`, null);
  }

  // 4. controlled spoken variants
  const variantId = VARIANTS.get(name);
  if (variantId) {
    const c = medCandidate(variantId, "spoken_variant", { note: `"${spoken}" is a known spoken/transcribed form of ${medicineById(variantId)!.name}.` });
    if (keep(c)) return result("needs_review", [c], `${c.note} Confirm before use.`);
  }

  // 5. approximate suggestions — never auto-selected
  const approx = approximate(name).filter(keep);
  if (approx.length === 1) return result("needs_review", approx, `Not an exact catalogue name. Closest: ${approx[0].display} (suggestion only).`);
  if (approx.length > 1) {
    const tie = approx[0].distance === approx[1].distance;
    return result(tie ? "ambiguous" : "needs_review", approx, `Not an exact catalogue name. Possible matches (suggestions only): ${approx.map((c) => c.display).join(", ")}.`, null);
  }
  return result("unknown", [], `"${spoken}" is not in the Parchi catalogue. It is kept exactly as dictated and must be verified by the doctor.`);
}

/** Ingredient ids behind a draft line's verified catalogue reference (for duplicate-ingredient checks). */
export const ingredientIdsOf = (medicineId: string | null | undefined) => medicineById(medicineId)?.ingredientIds ?? [];

/** Look up a candidate by key (for doctor "use this match" actions). */
export function candidateByKey(key: string, spokenStrength: string | null = null): MatchCandidate | null {
  const [kind, id] = key.split(":");
  if (kind === "brand") { const b = brandById(id); return b ? brandCandidate(b) : null; }
  if (kind === "med") return medicineById(id) ? citeMatchingProduct(medCandidate(id, "exact_generic"), spokenStrength) : null;
  return null;
}
