import { DOSE_PRESETS, FREQUENCIES, TIMINGS } from "../lib/vocab";
import { numberToWords, ordinalMedicine, spokenDose, spokenMedicineName, spokenStrength } from "../lib/spoken";
import { buildPatientScript, scriptToSpeech } from "../lib/script";
import { createHash } from "node:crypto";
import type { DraftMedicine, DraftState } from "../lib/types";

/** Case generator shared by the golden fixture (captured from the pre-registry code) and the live check. */
const med = (o: Partial<DraftMedicine>) => ({ id: "m", catalogId: null, nameVerified: false, spoken: "", clarify: [], notes: [], name: "Paracetamol", strength: "500 mg", dose: "1 tablet", frequency: "Three times a day (TDS)", timing: "After food", duration_days: 5, ...o }) as DraftMedicine;
const draft = (medicines: DraftMedicine[], o: Partial<DraftState> = {}): DraftState => ({ diagnosis: null, medicines, advice: [], follow_up_days: null, ...o });

export const NAMES = ["Paracetamol", "Azithromycin", "Amoxicillin", "Ibuprofen", "Cetirizine", "Pantoprazole", "Metformin", "Amlodipine", "ORS", "  metformin ", "Crocin", "Dolo 650", ""];
export const STRENGTHS = ["500 mg", "650 mg", "400/325 mg", "2.5 mg", "5 g", "100 ml", "1000 mg", "9999 mg", "10000 mg", "250 mcg", "5 gm", "21 mg", "99 mg", "abc"];
export const DOSES = [...DOSE_PRESETS, "2 tablets", "10 tablets", "3 capsules", "2 sachets", "1 teaspoon", "3 teaspoons", "10 ml", "250 mg", "half tablet", "1/2 tablet", "1½ tablets", "half a teaspoonful", "2 drops"];
export const FREQ_LABELS: (string | null)[] = [...FREQUENCIES.map((f) => f.label), "1-0-1", "1-1-1", "0-0-1", "1-1-1-1", "½-0-½", "1-0-1-0", "Every other day", null];
export const TIMING_LABELS: (string | null)[] = [...TIMINGS.map((t) => t.label), "At 5 pm", null];
export const DURATIONS = [1, 2, 3, 5, 7, 10, 14, 15, 21, 30, 45, 60, 99, 100, 101, 250, 999, 1000, 1234, 9999, 10000];

export interface GoldenCase { id: string; draft: DraftState; name: string; follow?: number | null; advice?: string[] }

export function goldenCases(): GoldenCase[] {
  const out: GoldenCase[] = [];
  FREQ_LABELS.forEach((f, i) => TIMING_LABELS.forEach((t, j) => out.push({ id: `ft-${i}-${j}`, name: "Asha Kumari (Synthetic)", draft: draft([med({ frequency: f, timing: t })]) })));
  NAMES.forEach((n, i) => STRENGTHS.forEach((s, j) => out.push({ id: `ns-${i}-${j}`, name: "Ramesh Patil", draft: draft([med({ name: n, strength: s })]) })));
  DOSES.forEach((d, i) => out.push({ id: `dose-${i}`, name: "Sunita", draft: draft([med({ dose: d })]) }));
  DURATIONS.forEach((d, i) => out.push({ id: `dur-${i}`, name: "Meena Rao", draft: draft([med({ duration_days: d })], { follow_up_days: d }) }));
  out.push({ id: "empty", name: "A", draft: draft([]) });
  out.push({ id: "nulls", name: "Nulls", draft: draft([med({ name: null, strength: null, dose: null, frequency: null, timing: null, duration_days: null })]) });
  out.push({ id: "seven", name: "Seven Meds", draft: draft(NAMES.slice(0, 7).map((n, i) => med({ name: n, duration_days: i + 1 })), { follow_up_days: 7, advice: ["  Drink water. ", "", "Rest."] }) });
  out.push({ id: "advice", name: "Adv", draft: draft([med({})], { advice: ["Avoid cold drinks.", "Return if fever persists."] }) });
  return out;
}

export interface GoldenFile { numbers: Record<string, string>; strengths: Record<string, string[]>; doses: Record<string, string[]>; names: Record<string, string[]>; ordinals: Record<string, string[]>; scripts: Record<string, Record<string, string>> }
const sha = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

/** Everything observable about the hi/mr language output, computed with the CURRENT code. */
export function computeGolden(langs: ("hi" | "mr")[]): GoldenFile {
  const g: GoldenFile = { numbers: {}, strengths: {}, doses: {}, names: {}, ordinals: {}, scripts: {} };
  const cases = goldenCases();
  for (const l of langs) {
    g.numbers[l] = sha([0, ...Array.from({ length: 10000 }, (_, i) => i + 1), 10001, 21.8, -3].map((n) => numberToWords(n, l)));
    g.strengths[l] = STRENGTHS.map((s) => spokenStrength(s, l));
    g.doses[l] = DOSES.map((d) => spokenDose(d, l));
    g.names[l] = NAMES.map((n) => spokenMedicineName(n, l));
    g.ordinals[l] = Array.from({ length: 9 }, (_, i) => ordinalMedicine(i, l));
    const s: Record<string, string> = {};
    for (const c of cases) {
      const plain = buildPatientScript(c.draft, { name: c.name }, l);
      const spoken = buildPatientScript(c.draft, { name: c.name }, l, { spoken: true });
      s[c.id] = sha({ plain, spoken, speech: scriptToSpeech(spoken) });
    }
    g.scripts[l] = s;
  }
  return g;
}
