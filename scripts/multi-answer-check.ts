/**
 * Round 3 · smart updates — one answer fills several open fields (parchi-ai-18x).
 * Offline and deterministic:  npm run test:multi-answer
 */
import assert from "node:assert/strict";
import { parseTranscript } from "../lib/parser";
import { parseMultiFieldAnswer } from "../lib/edit/answer";
import { collectClarifications } from "../lib/edit/clarifications";
import { applyEditOperations, correctionToOperation, previewEditOperations } from "../lib/edit/operations";
import { calculateQuantity } from "../lib/medicines/quantity";
import type { DraftState } from "../lib/types";

let n = 0;
const ok = (l: string) => { n++; console.log(`  ok ${String(n).padStart(2)}  ${l}`); };
const rxOf = (draft: DraftState) => ({ draft, unplaced: [] as string[], acknowledged: [] as string[], parser: "deterministic" as const });
const qty = (m: DraftState["medicines"][number]) => { const q = calculateQuantity(m); return q.status === "calculated" ? q.expression : q.message; };
const openFields = (d: DraftState, id: string) => collectClarifications(rxOf(d)).find((g) => g.medId === id)?.items.map((i) => i.field) ?? [];
const draftOf = () => parseTranscript("Paracetamol 650 mg tablet. Cetirizine 10 mg tablet.").draft;

for (const [label, said] of [["romanised", "Ek goli, din mein do baar, paanch din"], ["Devanagari", "एक गोली, दिन में दो बार, पाँच दिन"]] as const) {
  const d = draftOf();
  const [para, cet] = d.medicines;
  assert.deepEqual(openFields(d, para.id).filter((f) => f !== "name"), ["dose", "frequency", "duration_days"]);
  const before = structuredClone(d);
  const r = parseMultiFieldAnswer(said, rxOf(d), para.id);
  assert.ok(r.ok, "ok");
  if (!r.ok) throw new Error();
  const op = correctionToOperation(r, said);
  assert.equal(op.operation, "UPDATE_MEDICINE");
  assert.equal(op.targetMedicineId, para.id);
  assert.deepEqual(op.fieldChanges.map((c) => c.field).sort(), ["dose", "duration_days", "frequency"], "ONE operation carries all three fields");
  const [pv] = previewEditOperations(d, [op]);
  assert.equal(pv.status, "ok");
  assert.equal(pv.diffs.length, 3);
  assert.deepEqual(d, before, "preview does not mutate the draft");
  const after = applyEditOperations(d, [op]).draft;
  const p2 = after.medicines[0];
  assert.deepEqual([p2.dose, p2.frequency, p2.duration_days], ["1 tablet", "Twice a day (BD)", 5]);
  assert.equal(qty(p2), "1 tablet × 2 times/day × 5 days = 10 tablets", "quantity recalculated");
  assert.deepEqual(after.medicines[1], before.medicines[1], "the other medicine is untouched");
  assert.equal(after.medicines.length, 2);
  assert.deepEqual(openFields(after, para.id).filter((f) => f !== "name"), [], "resolved questions disappear");
  assert.deepEqual(openFields(after, cet.id), openFields(d, cet.id), "other medicine's questions remain");
  ok(`${label}: one utterance -> one previewed multi-field operation; 1 x 2 x 5 = 10 tablets; questions gone`);
}

// Never applies to another medicine.
{
  const d = draftOf();
  const [para, cet] = d.medicines;
  const r = parseMultiFieldAnswer("Cetirizine ek goli din mein do baar paanch din", rxOf(d), para.id);
  assert.ok(!r.ok);
  assert.ok(!r.ok && r.clarify && /Cetirizine/.test(r.error) && /Nothing was changed/.test(r.error));
  const r2 = parseMultiFieldAnswer("Cetirizine ek goli din mein do baar paanch din", rxOf(d), cet.id);
  assert.ok(r2.ok && r2.medId === cet.id, "naming the targeted medicine itself is fine");
  assert.ok(r2.ok && correctionToOperation(r2).targetMedicineId === cet.id);
  const unnamed = parseMultiFieldAnswer("ek goli din mein do baar paanch din", rxOf(d), cet.id);
  assert.ok(unnamed.ok && unnamed.medId === cet.id, "an unnamed answer goes to the targeted medicine, not the first one");
  ok("an answer naming another medicine is refused; unnamed answers apply only to the targeted id");
}

// Only OPEN fields are filled; the rest is reported, not applied.
{
  const d = draftOf();
  const [para] = d.medicines;
  const r = parseMultiFieldAnswer("ek goli, paanch din", rxOf(d), para.id);
  assert.ok(r.ok);
  if (!r.ok) throw new Error();
  assert.deepEqual([r.field, ...(r.related ?? []).map((x) => x.field)].sort(), ["dose", "duration_days"]);
  assert.match(r.notice ?? "", /Still to clarify.*frequency/i);
  const after = applyEditOperations(d, [correctionToOperation(r)]).draft;
  assert.deepEqual(openFields(after, para.id).filter((f) => f !== "name"), ["frequency"], "unanswered question stays open");
  const withStrength = parseMultiFieldAnswer("500 mg ek goli, paanch din", rxOf(d), para.id);
  assert.ok(withStrength.ok && withStrength.notice?.includes("ignored") && ![withStrength.field, ...(withStrength.related ?? []).map((x) => x.field)].includes("strength" as never), "a value for a field that is not open is ignored and said so");
  ok("partial answers fill only what was said; non-open fields are ignored");
}

// Ambiguous / contradictory answers change nothing.
{
  const d = draftOf();
  const [para] = d.medicines;
  const two = parseMultiFieldAnswer("ek goli din mein do baar ya teen baar paanch din", rxOf(d), para.id);
  assert.ok(!two.ok && two.clarify);
  const nothing = parseMultiFieldAnswer("theek hai", rxOf(d), para.id);
  assert.ok(!nothing.ok);
  const syrup = parseTranscript("Paracetamol syrup 120 mg/5 ml.").draft;
  const bad = parseMultiFieldAnswer("ek goli din mein do baar paanch din", rxOf(syrup), syrup.medicines[0].id);
  assert.ok(!bad.ok && bad.clarify, "a tablet dose is never forced onto a syrup");
  ok("ambiguity, no match and form conflicts are refused with nothing changed");
}

console.log(`\n${n} multi-field answer checks passed`);
