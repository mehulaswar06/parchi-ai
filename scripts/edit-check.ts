/**
 * Round 3 · smart updates prefactor — EditOperation model + one apply path (offline, deterministic):  npm run test:edit
 */
import assert from "node:assert/strict";
import { parseTranscript } from "../lib/parser";
import { parseCorrection } from "../lib/correction";
import { resolveAiCorrection } from "../lib/ai/correctionAi";
import { applyEditOperations, clarificationOperation, correctionToOperation, EditOperationSchema, previewEditOperations } from "../lib/edit/operations";
import { calculateQuantity } from "../lib/medicines/quantity";

const ok = (m: string) => console.log(`ok - ${m}`);
const TWO = "Paracetamol 650 mg ek tablet din mein do baar, do din tak. Cetirizine 10 mg ek goli raat ko, paanch din.";
const ONE = "Paracetamol 650 mg ek tablet din mein do baar, do din tak.";
const expr = (q: ReturnType<typeof calculateQuantity>) => (q.status === "calculated" ? q.expression : q.message);

// 1. Schema: stable ids only, shape rules
{
  const good = { operation: "UPDATE_MEDICINE", targetMedicineId: "abc", fieldChanges: [{ field: "frequency", value: "Three times a day (TDS)" }], sourceUtterance: "x" };
  const p = EditOperationSchema.parse(good);
  assert.equal(p.requiresClarification, false);
  assert.ok(!EditOperationSchema.safeParse({ ...good, targetMedicineId: null }).success, "UPDATE needs a target id");
  assert.ok(!EditOperationSchema.safeParse({ ...good, fieldChanges: [] }).success, "UPDATE needs changes");
  assert.ok(!EditOperationSchema.safeParse({ ...good, fieldChanges: [{ field: "bogus", value: 1 }] }).success, "unknown field rejected");
  assert.ok(!EditOperationSchema.safeParse({ operation: "ADD_MEDICINE", targetMedicineId: null }).success, "ADD needs proposedMedicine");
  assert.ok(!EditOperationSchema.safeParse({ operation: "REMOVE_MEDICINE", targetMedicineId: null }).success, "REMOVE needs a target id");
  assert.ok(!EditOperationSchema.safeParse({ ...good, requiresClarification: true }).success, "clarification must be CLARIFY_FIELD");
  assert.ok(EditOperationSchema.safeParse({ operation: "CLARIFY_FIELD", targetMedicineId: null, requiresClarification: true }).success);
  assert.ok(EditOperationSchema.safeParse({ operation: "UPDATE_MEDICINE", targetMedicineId: null, fieldChanges: [{ field: "follow_up_days", value: 5 }] }).success, "follow-up is draft-level");
  ok("EditOperation zod schema");
}

// 2. 'Din mein do baar nahi, teen baar' previews 1x2x2=4 -> 1x3x2=6 and applies; nothing else changes
{
  const d = parseTranscript(ONE).draft;
  const c = parseCorrection("Din mein do baar nahi, teen baar.", d);
  assert.ok(c.ok);
  const op = correctionToOperation(c as Extract<typeof c, { ok: true }>, "Din mein do baar nahi, teen baar.");
  assert.equal(op.operation, "UPDATE_MEDICINE");
  assert.equal(op.targetMedicineId, d.medicines[0].id);
  const [pv] = previewEditOperations(d, [op]);
  assert.equal(pv.status, "ok");
  assert.equal(pv.diffs.length, 1);
  assert.equal(pv.diffs[0].field, "frequency");
  assert.equal(expr(pv.quantity!.before), "1 tablet × 2 times/day × 2 days = 4 tablets");
  assert.equal(expr(pv.quantity!.after), "1 tablet × 3 times/day × 2 days = 6 tablets");
  const before = structuredClone(d);
  const r = applyEditOperations(d, [op]);
  assert.deepEqual(d, before, "input draft is never mutated");
  assert.equal(r.draft.medicines[0].frequency, (c as { value: string }).value);
  const { frequency: _a, ...restBefore } = d.medicines[0];
  const { frequency: _b, ...restAfter } = r.draft.medicines[0];
  assert.deepEqual(restAfter, restBefore, "only frequency changed on the line");
  assert.deepEqual({ ...r.draft, medicines: [] }, { ...d, medicines: [] }, "rest of draft untouched");
  ok("frequency correction previews 4 -> 6 tablets and changes only frequency");
}

// 3. Targeting is by id: reordering the array must not retarget; other lines are untouched
{
  const d = parseTranscript(TWO).draft;
  const c = parseCorrection("Cetirizine paanch din nahi, saat din.", d);
  assert.ok(c.ok && c.field === "duration_days");
  const op = correctionToOperation(c as Extract<typeof c, { ok: true }>);
  const reordered = { ...d, medicines: [...d.medicines].reverse() };
  const r = applyEditOperations(reordered, [op]);
  const cet = r.draft.medicines.find((m) => m.id === op.targetMedicineId)!;
  const pcm = r.draft.medicines.find((m) => m.id !== op.targetMedicineId)!;
  assert.equal(cet.duration_days, 7);
  assert.deepEqual(pcm, reordered.medicines.find((m) => m.id === pcm.id), "other medicine byte-identical");
  assert.equal(r.previews[0].diffs[0].before, "5 days");
  ok("updates target the stable id, not the array position");
}

// 4. Unknown id / clarification: no change, reported
{
  const d = parseTranscript(TWO).draft;
  const bad = applyEditOperations(d, [{ operation: "UPDATE_MEDICINE", targetMedicineId: "nope", fieldChanges: [{ field: "duration_days", value: 9 }] }]);
  assert.deepEqual(bad.draft, d);
  assert.equal(bad.previews[0].status, "rejected");
  const clar = applyEditOperations(d, [clarificationOperation("Which medicine?", null, "paanch din")]);
  assert.deepEqual(clar.draft, d);
  assert.equal(clar.previews[0].status, "needs_clarification");
  ok("unknown target and clarification operations change nothing");
}

// 5. Dose / form corrections: derived fields recomputed, dependent field handled
{
  const d = parseTranscript("Paracetamol 650 mg ek tablet din mein do baar, do din tak.").draft;
  const c = parseCorrection("Tablet nahi, syrup hai.", d);
  assert.ok(c.ok && c.field === "dosageForm");
  const op = correctionToOperation(c as Extract<typeof c, { ok: true }>);
  const [pv] = previewEditOperations(d, [op]);
  assert.deepEqual(pv.diffs.map((x) => x.field), ["dosageForm", "dose"]);
  assert.equal(pv.diffs[1].after, "— (re-enter for the new form)");
  const r = applyEditOperations(d, [op]);
  assert.equal(r.draft.medicines[0].dosageForm, "syrup");
  assert.equal(r.draft.medicines[0].dose, null);
  assert.equal(r.draft.medicines[0].dosageFormSource, "doctor_selected");
  assert.ok(r.blockers.some((b) => b.field === "dose"), "cleared dose surfaces as a blocker from the same path");

  const e = parseTranscript("Paracetamol 650 mg ek tablet din mein do baar, do din tak.").draft;
  const dc = parseCorrection("Ek tablet nahi, do tablets.", e);
  assert.ok(dc.ok && dc.field === "dose");
  const r2 = applyEditOperations(e, [correctionToOperation(dc as Extract<typeof dc, { ok: true }>)]);
  assert.equal(expr(calculateQuantity(r2.draft.medicines[0])), "2 tablets × 2 times/day × 2 days = 8 tablets");
  ok("dose and form corrections recompute form, quantity and blockers");
}

// 6. Gemini-resolved correction (fixture) takes the same path; follow-up is draft-level
{
  const d = parseTranscript(TWO).draft;
  const id = d.medicines[1].id;
  const ai = resolveAiCorrection({ status: "change", medicine_id: id, field: "duration_days", new_value: "7", stated_previous_value: "5", evidence: "paanch din nahi saat din", clarification_question: null }, d, "Cetirizine paanch din nahi saat din", "fx");
  assert.ok(ai.ok);
  const r = applyEditOperations(d, [correctionToOperation(ai as Extract<typeof ai, { ok: true }>)]);
  assert.equal(r.draft.medicines[1].duration_days, 7);
  const fu = resolveAiCorrection({ status: "change", medicine_id: null, field: "follow_up_days", new_value: "10", stated_previous_value: null, evidence: "das din baad dikhana", clarification_question: null }, d, "das din baad dikhana", "fx");
  assert.ok(fu.ok);
  const r2 = applyEditOperations(d, [correctionToOperation(fu as Extract<typeof fu, { ok: true }>)]);
  assert.equal(r2.draft.follow_up_days, 10);
  assert.equal(r2.previews[0].medName, "Follow-up");
  assert.deepEqual(r2.draft.medicines, d.medicines);
  ok("AI-resolved and follow-up corrections use the same apply path");
}

// 7. ADD / REMOVE by stable id, ordered, pure
{
  const d = parseTranscript(TWO).draft;
  const [a, b] = d.medicines;
  const added = applyEditOperations(d, [{ operation: "ADD_MEDICINE", targetMedicineId: null, proposedMedicine: { name: "Dolo 650", dose: "1 tablet", frequency: "Twice a day (BD)", duration_days: 3 }, sourceUtterance: "Dolo 650 bhi" }], { newId: () => "new1" });
  assert.equal(added.draft.medicines.length, 3);
  assert.equal(added.draft.medicines[2].id, "new1");
  assert.deepEqual(added.draft.medicines.slice(0, 2), d.medicines);
  const removed = applyEditOperations(added.draft, [{ operation: "REMOVE_MEDICINE", targetMedicineId: a.id, confirmed: true }]);
  assert.deepEqual(removed.draft.medicines.map((m) => m.id), [b.id, "new1"]);
  assert.equal(applyEditOperations(removed.draft, [{ operation: "REMOVE_MEDICINE", targetMedicineId: a.id, confirmed: true }]).previews[0].status, "rejected");
  ok("ADD_MEDICINE / REMOVE_MEDICINE by stable id");
}
