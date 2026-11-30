/**
 * Small curated DEMO drug catalog. It is a name-recognition aid only:
 * it carries no dose thresholds, contraindications, allergy or interaction data.
 */
export interface CatalogEntry {
  id: string;
  name: string; // generic / display name
  aliases: string[]; // brand names or spoken variants
  ingredients: string[]; // active ingredients, lower-case
  strengths: string[]; // commonly available strengths, used only to attach a unit to a spoken number
  form: "tablet" | "capsule" | "syrup" | "sachet";
}

export const CATALOG: CatalogEntry[] = [
  { id: "paracetamol", name: "Paracetamol", aliases: ["Crocin", "Dolo", "Calpol", "PCM"], ingredients: ["paracetamol"], strengths: ["500 mg", "650 mg"], form: "tablet" },
  { id: "azithromycin", name: "Azithromycin", aliases: ["Azithral", "Azee", "Azithro"], ingredients: ["azithromycin"], strengths: ["250 mg", "500 mg"], form: "tablet" },
  { id: "amoxicillin", name: "Amoxicillin", aliases: ["Mox", "Novamox"], ingredients: ["amoxicillin"], strengths: ["250 mg", "500 mg"], form: "capsule" },
  { id: "amox-clav", name: "Amoxicillin + Clavulanic acid", aliases: ["Augmentin", "Clavam"], ingredients: ["amoxicillin", "clavulanic acid"], strengths: ["625 mg"], form: "tablet" },
  { id: "ibuprofen", name: "Ibuprofen", aliases: ["Brufen"], ingredients: ["ibuprofen"], strengths: ["200 mg", "400 mg"], form: "tablet" },
  { id: "ibu-pcm", name: "Ibuprofen + Paracetamol", aliases: ["Combiflam"], ingredients: ["ibuprofen", "paracetamol"], strengths: ["400/325 mg"], form: "tablet" },
  { id: "cetirizine", name: "Cetirizine", aliases: ["Cetzine", "Okacet"], ingredients: ["cetirizine"], strengths: ["10 mg"], form: "tablet" },
  { id: "pantoprazole", name: "Pantoprazole", aliases: ["Pan", "Pantocid"], ingredients: ["pantoprazole"], strengths: ["40 mg"], form: "tablet" },
  { id: "ors", name: "ORS", aliases: ["Electral"], ingredients: ["oral rehydration salts"], strengths: ["21.8 g"], form: "sachet" },
  { id: "metformin", name: "Metformin", aliases: ["Glycomet"], ingredients: ["metformin"], strengths: ["500 mg", "1000 mg"], form: "tablet" },
  { id: "amlodipine", name: "Amlodipine", aliases: ["Amlong", "Stamlo"], ingredients: ["amlodipine"], strengths: ["5 mg", "10 mg"], form: "tablet" },
];

export const catalogById = (id: string | null | undefined) => CATALOG.find((c) => c.id === id) ?? null;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Exact match against generic name or alias (case/punctuation-insensitive). */
export function lookupExact(word: string): CatalogEntry | null {
  const w = norm(word);
  if (!w) return null;
  return CATALOG.find((c) => norm(c.name) === w || c.aliases.some((a) => norm(a) === w)) ?? null;
}

/** Find the first catalog drug mentioned in free text. Returns matched spoken term and its index. */
export function findInText(text: string): { entry: CatalogEntry; spoken: string; index: number } | null {
  let best: { entry: CatalogEntry; spoken: string; index: number } | null = null;
  for (const entry of CATALOG) {
    for (const term of [entry.name, ...entry.aliases]) {
      const re = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      const m = re.exec(text);
      if (m && (best === null || m.index < best.index || (m.index === best.index && term.length > best.spoken.length))) {
        best = { entry, spoken: m[0], index: m.index };
      }
    }
  }
  return best;
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

/** Fuzzy SUGGESTIONS only. Callers must never substitute these automatically. */
export function suggest(word: string, limit = 3): { entry: CatalogEntry; term: string; distance: number }[] {
  const w = norm(word);
  if (w.length < 3) return [];
  const scored: { entry: CatalogEntry; term: string; distance: number }[] = [];
  for (const entry of CATALOG) {
    let bestTerm = entry.name;
    let bestD = Infinity;
    for (const term of [entry.name, ...entry.aliases]) {
      const d = levenshtein(w, norm(term));
      if (d < bestD) { bestD = d; bestTerm = term; }
    }
    const threshold = Math.max(2, Math.floor(w.length * 0.4));
    if (bestD <= threshold) scored.push({ entry, term: bestTerm, distance: bestD });
  }
  return scored.sort((a, b) => a.distance - b.distance).slice(0, limit);
}

/** Return ingredient -> medicine indexes for any ingredient that appears in more than one line. */
export function duplicateIngredients(catalogIds: (string | null)[]): { ingredient: string; indexes: number[] }[] {
  const map = new Map<string, number[]>();
  catalogIds.forEach((id, i) => {
    const entry = catalogById(id);
    entry?.ingredients.forEach((ing) => map.set(ing, [...(map.get(ing) ?? []), i]));
  });
  return [...map.entries()].filter(([, idx]) => idx.length > 1).map(([ingredient, indexes]) => ({ ingredient, indexes }));
}
