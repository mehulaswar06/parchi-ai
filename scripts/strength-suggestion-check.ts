/**
 * Round 3 · smart updates — missing-strength catalogue suggestions (parchi-ai-q8e).
 * Offline and deterministic:  npm run test:strength
 */
import assert from "node:assert/strict";
import { parseTranscript } from "../lib/parser";
import { clarifiedIssueKeys, collectClarifications, resolveClarification } from "../lib/edit/clarifications";
import { NEEDS_DOCTOR_LABEL, SUGGESTION_LABEL, rankComparable, suggestStrengths, type StrengthEntry } from "../lib/edit/strengthSuggestions";
import { MEDICINES, BRANDS, fmtStrength } from "../lib/medicines/registry";
import type { DraftState } from "../lib/types";

let n = 0;
const ok = (l: string) => { n++; console.log(`  ok ${String(n).padStart(2)}  ${l}`); };
const rxOf = (draft: DraftState) => ({ draft, unplaced: [] as string[], acknowledged: [] as string[], parser: "deterministic" as const });
const med = (t: string) => parseTranscript(t).draft;
const first = (d: DraftState) => d.medicines[0];
const src = { kind: "jan_aushadhi", publisher: "test", identifier: "t", url: "", accessed: "" } as const;
const entry = (strengths: StrengthEntry["strengths"], form: StrengthEntry["form"] = "tablet", identifier = "t"): StrengthEntry => ({ strengths, form, source: { ...src, identifier } });

// ---- 14: exact identity + form -> every documented strength, lowest first, labelled, from the registry only
{
  const d = med("Paracetamol tablet din mein do baar paanch din");
  assert.equal(first(d).strength, null, "strength was not dictated");
  const s = suggestStrengths(first(d));
  assert.equal(s.status, "options");
  assert.equal(s.label, SUGGESTION_LABEL);
  assert.equal(SUGGESTION_LABEL, "Catalogue suggestion, doctor confirmation required");
  assert.deepEqual(s.options.map((o) => o.value), ["500 mg", "650 mg", "1000 mg"], "lowest first");
  const registry = new Set([...MEDICINES.find((m) => m.id === "paracetamol")!.products.map((p) => fmtStrength(p.strengths)), ...BRANDS.filter((b) => b.medicineId === "paracetamol" && b.strengths).map((b) => fmtStrength(b.strengths))]);
  for (const o of s.options) { assert.ok(registry.has(o.value), `${o.value} is a documented registry strength`); assert.ok(o.sources.length > 0, "each option cites its source"); assert.equal(o.form, "tablet"); }
  assert.ok(s.options.find((o) => o.value === "650 mg")!.sources.length > 1, "same strength from several documents is one option with all sources");
  ok("14 paracetamol tablet, strength not dictated: 500/650/1000 mg, lowest first, labelled, sourced from the registry");

  const combo = suggestStrengths(first(med("Combiflam ek goli din mein teen baar")));
  assert.equal(combo.status, "options");
  assert.deepEqual(combo.options.map((o) => o.value), ["400 mg + 325 mg"], "combination: only that combination's documented strength");
  const ibu = suggestStrengths(first(med("Ibuprofen tablet teen baar")));
  assert.deepEqual(ibu.options.map((o) => o.value), ["200 mg", "400 mg"], "single-ingredient ibuprofen never lists the ibuprofen+paracetamol combination");
  ok("14b a combination and its single ingredient never share a list");
}

// ---- 15: nothing is prescribed until the doctor selects one
{
  const d = med("Paracetamol tablet din mein do baar paanch din");
  const before = structuredClone(d);
  const m = first(d);
  const groups = collectClarifications(rxOf(d));
  const item = groups[0].items.find((i) => i.field === "strength")!;
  assert.equal(item.suggestionLabel, SUGGESTION_LABEL);
  assert.deepEqual(item.choices.map((c) => c.value), ["500 mg", "650 mg", "1000 mg"]);
  assert.equal(item.current, null, "the panel shows no strength");
  assert.deepEqual(d, before, "listing suggestions changes nothing");
  assert.equal(m.strength, null);
  const picked = resolveClarification(d, m.id, "strength", "650 mg");
  assert.equal(first(picked).strength, "650 mg", "only after the doctor selects it");
  assert.deepEqual(d, before, "input never mutated");
  assert.ok(!collectClarifications(rxOf(picked)).some((g) => g.items.some((i) => i.field === "strength")), "the strength question is gone");
  assert.equal(suggestStrengths(first(picked)).status, "not_applicable", "a set strength is never second-guessed");
  assert.ok(clarifiedIssueKeys(groups).size > 0);
  ok("15 no strength is written until the doctor selects one; selecting writes exactly that option");
}

// ---- 16: no compatible verified option -> 'Strength needs doctor confirmation'
{
  assert.equal(NEEDS_DOCTOR_LABEL, "Strength needs doctor confirmation");
  const cap = suggestStrengths(first(med("Amoxicillin capsule teen baar")));
  assert.equal(cap.status, "needs_doctor");
  assert.equal(cap.label, NEEDS_DOCTOR_LABEL);
  assert.equal(cap.options.length, 0, "no verified capsule product: nothing invented");
  const noForm = suggestStrengths(first(med("Paracetamol din mein do baar paanch din")));
  assert.equal(noForm.status, "needs_doctor", "dosage form unknown: never compared across forms");
  const syrup = suggestStrengths(first(med("Paracetamol syrup teen baar")));
  assert.equal(syrup.status, "needs_doctor", "registry holds no verified syrup strength");
  const unknown = suggestStrengths(first(med("Zyxomab tablet teen baar")));
  assert.equal(unknown.status, "needs_doctor", "unverified identity");
  const item = collectClarifications(rxOf(med("Amoxicillin capsule teen baar")))[0].items.find((i) => i.field === "strength")!;
  assert.equal(item.suggestionLabel, NEEDS_DOCTOR_LABEL);
  assert.equal(item.choices.length, 0);
  ok("16 no compatible verified option (other form, unknown form, unknown identity): 'Strength needs doctor confirmation'");
}

// ---- 17: incomparable entries are excluded; ordering is by comparable amount
{
  const entries: StrengthEntry[] = [
    entry([{ ingredientId: "paracetamol", value: 1, unit: "g" }], "tablet", "a"),
    entry([{ ingredientId: "paracetamol", value: 250000, unit: "mcg" }], "tablet", "b"),
    entry([{ ingredientId: "paracetamol", value: 500, unit: "mg" }], "tablet", "c"),
    entry([{ ingredientId: "paracetamol", value: 500, unit: "mg" }], "tablet", "d"),
    entry([{ ingredientId: "paracetamol", value: 100, unit: "mg" }], "sachet", "other-form"),
    entry([{ ingredientId: "paracetamol", value: 325, unit: "mg" }, { ingredientId: "caffeine", value: 50, unit: "mg" }], "tablet", "other-combo"),
    entry([{ ingredientId: "caffeine", value: 50, unit: "mg" }], "tablet", "other-ingredient"),
    entry([{ ingredientId: "paracetamol", value: 120, unit: "ml" as never }], "tablet", "other-unit"),
  ];
  const r = rankComparable(entries, ["paracetamol"], "tablet");
  assert.deepEqual(r.options.map((o) => o.label), ["250000 mcg", "500 mg", "1 g"], "units compared by amount (250 mg < 500 mg < 1 g)");
  assert.equal(r.excluded, 4, "other form, other combination, other ingredient and an incomparable unit are excluded");
  assert.equal(r.options[1].sources.length, 2, "duplicates merged with both sources");
  const combo = rankComparable([entry([{ ingredientId: "ibuprofen", value: 400, unit: "mg" }, { ingredientId: "paracetamol", value: 325, unit: "mg" }]), entry([{ ingredientId: "ibuprofen", value: 200, unit: "mg" }, { ingredientId: "paracetamol", value: 325, unit: "mg" }]), entry([{ ingredientId: "paracetamol", value: 325, unit: "mg" }, { ingredientId: "ibuprofen", value: 400, unit: "mg" }])], ["ibuprofen", "paracetamol"], "tablet");
  assert.deepEqual(combo.options.map((o) => o.label), ["200 mg + 325 mg", "400 mg + 325 mg"], "combinations compared ingredient by ingredient; a different ingredient order is not comparable");
  ok("17 different forms, ingredient combinations and incomparable units are excluded; lowest comparable first");
}

console.log(`\n${n} checks passed`);
