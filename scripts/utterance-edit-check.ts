/**
 * Round 3 · smart updates — several edits in one utterance + ambiguity handling (parchi-ai-mtp).
 * Offline and deterministic:  npm run test:utterance
 */
import assert from "node:assert/strict";
import { parseTranscript } from "../lib/parser";
import { applyEditOperations, previewEditOperations } from "../lib/edit/operations";
import { chooseOption, needsMultiEditReview, parseUtterance, splitUtterance, type UtteranceEdit } from "../lib/edit/utterance";
import { calculateQuantity } from "../lib/medicines/quantity";
import type { DraftState } from "../lib/types";

let n = 0;
const ok = (l: string) => { n++; console.log(`  ok ${String(n).padStart(2)}  ${l}`); };
const TWO = "Paracetamol 650 mg ek tablet din mein do baar, do din tak. Cetirizine 10 mg ek goli raat ko, paanch din.";
const need = <T,>(x: T | null | undefined): T => { assert.ok(x); return x as T; };
const apply = (d: DraftState, e: UtteranceEdit, confirmed = false) => applyEditOperations(d, [{ ...need(e.operation), confirmed } as never], { newId: () => "gen" }).draft;
const qty = (m: DraftState["medicines"][number]) => { const q = calculateQuantity(m); return q.status === "calculated" ? q.expression : q.message; };
const named = (d: DraftState, name: string) => need(d.medicines.find((m) => m.name === name));

// ---- update frequency / duration: one UPDATE, never a duplicate row
{
  const d = parseTranscript(TWO).draft;
  const before = structuredClone(d);
  const [e] = parseUtterance("Paracetamol teen baar kar do", d);
  assert.equal(e.status, "ready");
  assert.equal(e.operation!.operation, "UPDATE_MEDICINE");
  assert.deepEqual(e.operation!.fieldChanges, [{ field: "frequency", value: "Three times a day (TDS)" }]);
  assert.equal(e.operation!.targetMedicineId, d.medicines[0].id, "targets the existing line by stable id");
  const after = apply(d, e);
  assert.equal(after.medicines.length, d.medicines.length, "UPDATE never creates a duplicate row");
  assert.equal(qty(after.medicines[0]), "1 tablet × 3 times/day × 2 days = 6 tablets", "quantity recomputed");
  assert.deepEqual(after.medicines[1], before.medicines[1], "other line untouched");
  assert.deepEqual(d, before, "input never mutated");
  ok("'Paracetamol teen baar kar do' -> UPDATE(frequency) on the existing row, no duplicate");

  const dolo = parseTranscript("Dolo 650 ek tablet din mein do baar do din. Cetirizine 10 mg ek goli raat ko, paanch din.").draft;
  const [e2] = parseUtterance("Dolo ka duration paanch din kar do", dolo);
  assert.equal(e2.status, "ready");
  assert.deepEqual(e2.operation!.fieldChanges, [{ field: "duration_days", value: 5 }]);
  assert.equal(e2.operation!.targetMedicineId, dolo.medicines[0].id, "brand word 'Dolo' finds 'Dolo 650'");
  const a2 = apply(dolo, e2);
  assert.equal(a2.medicines.length, 2);
  assert.equal(a2.medicines[0].duration_days, 5);
  assert.equal(qty(a2.medicines[0]), "1 tablet × 2 times/day × 5 days = 10 tablets");
  ok("'Dolo ka duration paanch din kar do' -> UPDATE(duration) on Dolo 650");
}

// ---- two operations from one utterance, independently applicable
{
  const d = parseTranscript(TWO).draft;
  const text = "Paracetamol teen baar kar do aur Amoxicillin add karo";
  assert.deepEqual(splitUtterance(text), ["Paracetamol teen baar kar do", "Amoxicillin add karo"]);
  const edits = parseUtterance(text, d, { newId: () => "amox1" });
  assert.equal(edits.length, 2);
  assert.deepEqual(edits.map((e) => [e.kind, e.status, e.operation?.operation]), [["update", "ready", "UPDATE_MEDICINE"], ["add", "ready", "ADD_MEDICINE"]]);
  assert.ok(needsMultiEditReview(edits));
  for (const e of edits) assert.equal(previewEditOperations(d, [e.operation!])[0].status, "ok", "each is previewable on its own");

  const onlyAdd = apply(d, edits[1]);
  assert.equal(onlyAdd.medicines.length, 3);
  assert.equal(named(onlyAdd, "Paracetamol").frequency, d.medicines[0].frequency, "rejecting the update leaves it unchanged");
  const onlyUpdate = apply(d, edits[0]);
  assert.equal(onlyUpdate.medicines.length, 2, "rejecting the add adds nothing");
  assert.equal(named(onlyUpdate, "Paracetamol").frequency, "Three times a day (TDS)");
  assert.deepEqual(apply(apply(d, edits[0]), edits[1]), apply(apply(d, edits[1]), edits[0]), "order of applying does not matter");
  ok("two operations from one utterance are previewed and applied/rejected independently");

  // update + remove in one utterance; and 'ek aur medicine' is not a split
  const [r, u] = parseUtterance("Paracetamol hata do aur cetirizine ka duration saat din kar do", d);
  assert.equal(r.kind, "remove");
  assert.equal(u.operation!.fieldChanges[0].value, 7);
  const afterU = apply(d, u);
  assert.equal(apply(afterU, r).medicines.length, 2, "an unconfirmed removal changes nothing");
  assert.equal(apply(afterU, r, true).medicines.length, 1);
  assert.equal(splitUtterance("Ek aur medicine add karo, Dolo 650").length, 1);
  ok("remove + update in one utterance; 'ek aur medicine' stays one edit");
}

// ---- ambiguous add-vs-update asks instead of guessing
{
  const d = parseTranscript(TWO).draft;
  const before = structuredClone(d);
  const [e] = parseUtterance("Paracetamol add karo 500 mg ek tablet teen baar", d, { newId: () => "p2" });
  assert.equal(e.status, "needs_choice");
  assert.ok(/already in this prescription/.test(e.question!));
  assert.deepEqual(e.options.map((o) => o.id), [`update:${d.medicines[0].id}`, "add", "skip"]);
  assert.deepEqual(d, before, "nothing is changed while asking");
  assert.equal(apply(d, e).medicines.length, 2, "the question itself applies nothing (CLARIFY_FIELD)");

  const upd = chooseOption(e, `update:${d.medicines[0].id}`);
  assert.equal(upd.operation!.operation, "UPDATE_MEDICINE");
  const u = apply(d, upd);
  assert.equal(u.medicines.length, 2, "update: no duplicate row");
  assert.equal(u.medicines[0].strength, "500 mg");
  const added = apply(d, chooseOption(e, "add"));
  assert.equal(added.medicines.length, 3);
  assert.equal(added.medicines[0].strength, "650 mg", "add keeps the existing line as it was");
  const skipped = chooseOption(e, "skip");
  assert.equal(skipped.status, "skipped");
  assert.equal(skipped.operation, null);
  ok("add of a medicine already in the draft asks: update that line, add a separate line, or skip");

  const [same] = parseUtterance("Cetirizine add karo", d);
  assert.equal(same.status, "needs_choice");
  assert.deepEqual(same.options.map((o) => o.id), ["add", "skip"], "nothing dictated that differs: only add-again or skip");
  const [explicit] = parseUtterance("Ek aur medicine add karo, Paracetamol 500 mg", d);
  assert.equal(explicit.status, "ready", "'ek aur medicine' explicitly asks for a new line");
  ok("unambiguous or explicit adds are not blocked");
}

// ---- two similar existing medicines -> which one?
{
  const d = parseTranscript("Paracetamol 650 mg ek tablet do baar do din. Paracetamol 500 mg ek tablet teen baar do din.").draft;
  const before = structuredClone(d);
  const [e] = parseUtterance("Paracetamol ka duration paanch din kar do", d);
  assert.equal(e.status, "needs_choice");
  assert.ok(/Which one/.test(e.question!));
  assert.equal(e.options.filter((o) => o.operation).length, 2);
  assert.deepEqual(d, before);
  const pick = chooseOption(e, d.medicines[1].id);
  assert.equal(pick.status, "ready");
  const after = apply(d, pick);
  assert.equal(after.medicines.length, 2);
  assert.equal(after.medicines[1].duration_days, 5);
  assert.equal(after.medicines[0].duration_days, 2, "the other similar medicine is untouched");
  const [narrow] = parseUtterance("Paracetamol 500 ka duration paanch din kar do", d);
  assert.equal(narrow.status, "ready", "a spoken strength names the line");
  assert.equal(narrow.operation!.targetMedicineId, d.medicines[1].id);
  const [rm] = parseUtterance("Paracetamol hata do", d);
  assert.equal(rm.status, "needs_choice", "remove asks too");
  ok("two similar medicines -> 'which one?'; the chosen id is the only one changed");
}

// ---- 'Tablet nahi syrup hai' (CLARIFY dosageForm)
{
  const one = parseTranscript("Paracetamol 650 mg ek tablet din mein do baar, do din tak.").draft;
  const [a] = parseUtterance("Tablet nahi syrup hai", one);
  assert.equal(a.status, "ready");
  assert.deepEqual(a.operation!.fieldChanges.map((c) => [c.field, c.value]), [["dosageForm", "syrup"], ["dose", null]]);
  const d = parseTranscript(TWO).draft;
  const [b] = parseUtterance("Tablet nahi syrup hai", d);
  assert.equal(b.status, "needs_choice", "no medicine named, several in the draft: asked, not guessed");
  assert.equal(b.operation!.operation, "CLARIFY_FIELD");
  assert.equal(b.options.filter((o) => o.operation).length, 2);
  const after = apply(d, chooseOption(b, d.medicines[0].id));
  assert.equal(after.medicines[0].dosageForm, "syrup");
  assert.equal(after.medicines[1].dosageForm, d.medicines[1].dosageForm);
  const [c] = parseUtterance("Paracetamol syrup nahi", d);
  assert.notEqual(c.status, "ready", "unparseable change is an error, not a guess");
  ok("'Tablet nahi syrup hai' -> CLARIFY which medicine, then UPDATE(dosageForm) on the chosen one only");
}

console.log(`\n${n} checks passed`);
