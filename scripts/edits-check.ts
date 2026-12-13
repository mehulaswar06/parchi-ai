/**
 * Edit-operation model + single apply path (parchi-ai-y7j). Offline, deterministic:  npm run test:edits
 */
import assert from "node:assert/strict";
import { parseTranscript } from "../lib/parser";
import { parseCorrection } from "../lib/correction";
import { resolveAiCorrection } from "../lib/ai/correctionAi";
import { applyEditOperations, correctionToOperation, EditOperationSchema, previewEditOperations, type EditOperation } from "../lib/edits/operations";
import { calculateQuantity } from "../lib/medicines/quantity";
import { confirmCandidate, viewMatch } from "../lib/medicines/draftMatch";
import { FREQUENCIES } from "../lib/vocab";
import { parseAddRemove, parseEditUtterance, splitClauses } from "../lib/edits/parse";
import { collectClarifications } from "../lib/edits/clarify";
import { resolveAiOperations } from "../lib/ai/editOpsAi";
import { planConfirm, planDraftPatch } from "../lib/data/approval";
import { fingerprint } from "../lib/validate";
import type { Prescription } from "../lib/types";
import { STRENGTH_SUGGESTION_LABEL, strengthSuggestions } from "../lib/medicines/strengths";
import { candidateByKey } from "../lib/medicines/match";

let n = 0;
const ok = (l: string) => { n++; console.log(`  ok ${String(n).padStart(2)}  ${l}`); };
const TDS = FREQUENCIES.find((f) => f.code === "TDS")!.label;
const total = (q: ReturnType<typeof calculateQuantity> | null) => (q && q.status === "calculated" ? q.expression : "none");
const rxOf = (text: string) => { const p = parseTranscript(text); return { draft: p.draft, unplaced: p.unplaced, acknowledged: [] as string[], parser: "deterministic" as const }; };

// 1. Schema: targets by stable id; invalid shapes rejected
{
  const good: EditOperation = { id: "op-1", operation: "UPDATE_MEDICINE", targetMedicineId: "abc12345", targetName: "Paracetamol", proposedMedicine: null,
    fieldChanges: [{ field: "frequency", label: "Frequency", before: "x", after: TDS, value: TDS }], sourceUtterance: "teen baar", requiresClarification: false, clarificationQuestion: null, source: "local" };
  assert.ok(EditOperationSchema.safeParse(good).success);
  assert.ok(!EditOperationSchema.safeParse({ ...good, targetMedicineId: null }).success, "medicine change without target id");
  assert.ok(!EditOperationSchema.safeParse({ ...good, operation: "REMOVE_MEDICINE" }).success, "remove carries no field changes");
  assert.ok(!EditOperationSchema.safeParse({ ...good, operation: "ADD_MEDICINE" }).success, "add needs proposedMedicine and no target");
  assert.ok(!EditOperationSchema.safeParse({ ...good, fieldChanges: [...good.fieldChanges, ...good.fieldChanges] }).success, "field twice");
  assert.ok(!EditOperationSchema.safeParse({ ...good, operation: "RENAME" }).success);
  ok("EditOperation schema: stable-id targets, operation-specific shape rules");
}
// 2/4. Existing correction → operation → preview 4 → 6 tablets → apply
{
  const rx = rxOf("Paracetamol 650 mg ek tablet din mein do baar, do din tak.");
  const c = parseCorrection("Din mein do baar nahi, teen baar.", rx.draft);
  const op = correctionToOperation(c, "Din mein do baar nahi, teen baar.", rx.draft);
  assert.equal(op.operation, "UPDATE_MEDICINE"); assert.equal(op.targetMedicineId, rx.draft.medicines[0].id);
  assert.deepEqual(op.fieldChanges.map((f) => [f.field, f.after]), [["frequency", TDS]]);
  const pv = previewEditOperations(rx, [op]);
  assert.equal(pv.medicines.length, 1);
  assert.equal(total(pv.medicines[0].quantityBefore), "1 tablet × 2 times/day × 2 days = 4 tablets");
  assert.equal(total(pv.medicines[0].quantityAfter), "1 tablet × 3 times/day × 2 days = 6 tablets");
  const r = applyEditOperations(rx.draft, [op]);
  assert.deepEqual(r.applied, [op.id]); assert.equal(r.draft.medicines[0].frequency, TDS);
  assert.equal(rx.draft.medicines[0].frequency !== TDS, true, "input draft not mutated");
  ok("“Din mein do baar nahi, teen baar” → UPDATE op; preview 1×2×2=4 → 1×3×2=6; applied by id; input untouched");
}
// 5. Unchanged medicines and fields untouched
{
  const rx = rxOf("Paracetamol 650 mg ek tablet din mein do baar, do din tak. Cetirizine 10 mg ek goli raat ko, paanch din.");
  const c = parseCorrection("Paracetamol do din nahi, paanch din", rx.draft);
  const r = applyEditOperations(rx.draft, [correctionToOperation(c, "x", rx.draft)]);
  assert.deepEqual(r.draft.medicines[1], rx.draft.medicines[1], "other medicine identical");
  const [a, b] = [rx.draft.medicines[0], r.draft.medicines[0]];
  assert.equal(b.duration_days, 5);
  for (const k of ["id", "name", "strength", "dose", "frequency", "timing", "catalogId", "dosageForm"] as const) assert.deepEqual(b[k], a[k], k);
  ok("only the targeted field of the targeted medicine changes");
}
// 3. Form / dose / strength / name / follow-up recompute derived fields in one place
{
  const rx = rxOf("Paracetamol 650 mg ek goli din mein do baar, do din tak.");
  const form = correctionToOperation(parseCorrection("Tablet nahi, syrup hai.", rx.draft), "Tablet nahi, syrup hai.", rx.draft);
  assert.equal(form.operation, "CLARIFY_FIELD"); assert.deepEqual(form.fieldChanges.map((f) => f.field), ["dosageForm", "dose"]);
  let m = applyEditOperations(rx.draft, [form]).draft.medicines[0];
  assert.deepEqual([m.dosageForm, m.dosageFormSource, m.dose], ["syrup", "doctor_selected", null]);
  assert.equal(calculateQuantity(m).status, "not_calculated");

  const generic = rxOf("Paracetamol 650 mg din mein do baar, do din tak.");
  const dose = correctionToOperation(parseCorrection("Paracetamol ek goli", generic.draft), "x", generic.draft);
  m = applyEditOperations(generic.draft, [dose]).draft.medicines[0];
  assert.deepEqual([m.dose, m.dosageForm, m.dosageFormSource], ["1 tablet", "tablet", "doctor_selected"], "dose establishes form");

  const nameOp: EditOperation = { id: "op-n", operation: "UPDATE_MEDICINE", targetMedicineId: rx.draft.medicines[0].id, targetName: "Paracetamol", proposedMedicine: null,
    fieldChanges: [{ field: "name", label: "Medicine name", before: "Paracetamol", after: "Dolo 650", value: "Dolo 650" }], sourceUtterance: "x", requiresClarification: false, clarificationQuestion: null, source: "local" };
  m = applyEditOperations(rx.draft, [nameOp]).draft.medicines[0];
  assert.equal(viewMatch(m).effective?.brandId, "dolo-650"); assert.equal(m.catalogId, "paracetamol"); assert.equal(m.match?.decision, "pending");

  // Prescription-level change (follow-up) has no target medicine and leaves every medicine untouched.
  const fuOp: EditOperation = { ...nameOp, id: "op-f", targetMedicineId: null, fieldChanges: [{ field: "follow_up_days", label: "Follow-up", before: "—", after: "7 days", value: 7 }] };
  const r = applyEditOperations(rx.draft, [fuOp]);
  assert.equal(r.draft.follow_up_days, 7); assert.deepEqual(r.draft.medicines, rx.draft.medicines);
  ok("derived fields recomputed: form→dose cleared, dose→form, name→re-match (pending), follow-up prescription-level");
}
// 6. Never guess: clarifications, unknown targets and invalid ops are rejected
{
  const rx = rxOf("Paracetamol 650 mg ek tablet din mein do baar, do din tak. Cetirizine 10 mg ek goli raat ko, paanch din.");
  const unclear = correctionToOperation(parseCorrection("Din mein do baar nahi, teen baar.", rx.draft), "x", rx.draft);
  assert.ok(unclear.requiresClarification && /Which medicine/i.test(unclear.clarificationQuestion ?? ""));
  let r = applyEditOperations(rx.draft, [unclear]);
  assert.equal(r.applied.length, 0); assert.equal(r.rejected.length, 1); assert.deepEqual(r.draft, rx.draft);
  const ghost = correctionToOperation(parseCorrection("Paracetamol do din nahi, paanch din", rx.draft), "x", rx.draft);
  r = applyEditOperations({ ...rx.draft, medicines: rx.draft.medicines.slice(1) }, [ghost]);
  assert.equal(r.rejected[0].reason, "target medicine is no longer in the draft");
  ok("clarification-needed, stale-target and invalid operations are rejected; draft unchanged");
}
// 7. Gemini resolver results take the same path
{
  const rx = rxOf("Paracetamol 650 mg ek tablet din mein do baar, do din tak.");
  const id = rx.draft.medicines[0].id;
  const g = resolveAiCorrection({ status: "change", medicine_id: id, field: "duration_days", new_value: "5", stated_previous_value: "2", evidence: "do din nahi paanch din", clarification_question: null }, rx.draft, "Paracetamol do din nahi paanch din", "fx");
  const op = correctionToOperation(g, "Paracetamol do din nahi paanch din", rx.draft);
  assert.equal(op.source, "gemini"); assert.equal(op.evidence, "do din nahi paanch din");
  assert.equal(total(previewEditOperations(rx, [op]).medicines[0].quantityAfter), "1 tablet × 2 times/day × 5 days = 10 tablets");
  ok("Gemini-interpreted corrections use the same operation + preview + apply path");
}
// ---------------------------------------------------------------- parchi-ai-pve: add / remove by voice
{
  const rx = rxOf("Paracetamol 650 mg ek tablet din mein do baar, do din tak.");
  const ops = parseAddRemove("Ek aur medicine add karo, Dolo 650 ek goli raat ko, teen din", rx.draft)!;
  assert.equal(ops.length, 1); assert.equal(ops[0].operation, "ADD_MEDICINE"); assert.equal(ops[0].requiresClarification, false);
  assert.equal(ops[0].targetMedicineId, null, "add never targets an existing line");
  const r = applyEditOperations(rx.draft, ops);
  assert.deepEqual(r.draft.medicines.map((m) => m.name), ["Paracetamol", "Dolo 650"]);
  assert.deepEqual(r.draft.medicines[0], rx.draft.medicines[0], "original medicine unchanged on add");
  const added = r.draft.medicines[1];
  assert.notEqual(added.id, rx.draft.medicines[0].id);
  assert.equal(viewMatch(added).effective?.brandId, "dolo-650"); assert.equal(added.match?.decision, "pending", "new line still needs doctor confirmation");
  assert.equal(total(calculateQuantity(added)), "1 tablet × 1 time/day × 3 days = 3 tablets");
  const pv = previewEditOperations(rx, ops);
  assert.deepEqual(pv.medicines.map((m) => m.status), ["added"]);
  ok("“Ek aur medicine add karo, Dolo 650 …” → new line with its own id + quantity; original line untouched");
}
{
  const rx = rxOf("Paracetamol 650 mg ek tablet din mein do baar, do din tak. Cetirizine 10 mg ek goli raat ko, paanch din.");
  const [rm] = parseAddRemove("Paracetamol hata do", rx.draft)!;
  assert.equal(rm.operation, "REMOVE_MEDICINE"); assert.equal(rm.targetMedicineId, rx.draft.medicines[0].id); assert.equal(rm.requiresClarification, false);
  const r = applyEditOperations(rx.draft, [rm]);
  assert.deepEqual(r.draft.medicines.map((m) => m.name), ["Cetirizine"]);
  assert.deepEqual(r.draft.medicines[0], rx.draft.medicines[1], "remaining medicine and its quantity untouched");
  assert.deepEqual(previewEditOperations(rx, [rm]).medicines.map((m) => [m.name, m.status]), [["Paracetamol", "removed"]]);
  for (const t of ["हटा दो paracetamol", "remove cetirizine", "Cetirizine nikal do"]) assert.equal(parseAddRemove(t, rx.draft)![0].requiresClarification, false, t);
  ok("“Paracetamol hata do” → REMOVE by stable id (Hindi/English variants); other line untouched");
}
{
  const rx = rxOf("Paracetamol 650 mg ek tablet din mein do baar, do din tak.");
  const unknown = parseAddRemove("Xylomax hata do", rx.draft)![0];
  assert.ok(unknown.requiresClarification && unknown.targetMedicineId === null);
  assert.deepEqual(applyEditOperations(rx.draft, [unknown]).draft, rx.draft);
  const noName = parseAddRemove("ek aur medicine add karo", rx.draft)![0];
  assert.ok(noName.requiresClarification && /Which medicine should be added/.test(noName.clarificationQuestion!));
  const dup = parseAddRemove("Paracetamol 500 mg add karo", rx.draft)![0];
  assert.ok(dup.requiresClarification && /already in this prescription/.test(dup.clarificationQuestion!), "same medicine again asks add-vs-update");
  assert.equal(parseAddRemove("Paracetamol do din nahi, paanch din", rx.draft), null, "plain corrections are not add/remove");
  ok("remove of an absent medicine, add without a name, and re-adding an existing medicine all ask instead of guessing");
}
// ---------------------------------------------------------------- parchi-ai-mtp: several edits per utterance + ambiguity
{
  const rx = rxOf("Paracetamol 650 mg ek tablet din mein do baar, do din tak. Dolo 650 ek goli raat ko, teen din.");
  const [pcm, dolo] = rx.draft.medicines;
  const f = parseEditUtterance("Paracetamol din mein teen baar kar do", rx.draft);
  assert.equal(f.length, 1); assert.equal(f[0].targetMedicineId, pcm.id, "named line wins over same-ingredient brand");
  assert.deepEqual(f[0].fieldChanges.map((x) => [x.field, x.after]), [["frequency", TDS]]);
  const du = parseEditUtterance("Dolo ka duration paanch din kar do", rx.draft);
  assert.equal(du[0].targetMedicineId, dolo.id); assert.deepEqual(du[0].fieldChanges.map((x) => [x.field, x.value]), [["duration_days", 5]]);
  const r = applyEditOperations(rx.draft, du);
  assert.equal(r.draft.medicines.length, 2, "update never creates a duplicate line"); assert.deepEqual(r.draft.medicines[0], pcm);
  ok("“Paracetamol din mein teen baar kar do” / “Dolo ka duration paanch din kar do” → UPDATE of the named line only");
}
{
  const rx = rxOf("Paracetamol 650 mg ek tablet din mein do baar, do din tak.");
  const ops = parseEditUtterance("Paracetamol teen baar kar do aur cetirizine 10 mg ek goli raat ko paanch din add karo", rx.draft);
  assert.deepEqual(ops.map((o) => o.operation), ["UPDATE_MEDICINE", "ADD_MEDICINE"]);
  assert.ok(ops.every((o) => !o.requiresClarification));
  const both = applyEditOperations(rx.draft, ops).draft;
  assert.deepEqual(both.medicines.map((m) => [m.name, total(calculateQuantity(m))]), [["Paracetamol", "1 tablet × 3 times/day × 2 days = 6 tablets"], ["Cetirizine", "1 tablet × 1 time/day × 5 days = 5 tablets"]]);
  const onlyAdd = applyEditOperations(rx.draft, [ops[1]]).draft;
  assert.equal(onlyAdd.medicines[0].frequency, rx.draft.medicines[0].frequency, "skipping one operation leaves its change out");
  assert.deepEqual(splitClauses("Paracetamol subah aur shaam kar do"), ["Paracetamol subah aur shaam kar do"], "'subah aur shaam' is one clause");
  ok("two operations in one utterance (UPDATE + ADD), each applicable on its own; 'subah aur shaam' not split");
}
{
  const rx = rxOf("Paracetamol 650 mg ek tablet din mein do baar, do din tak.");
  const dup = parseEditUtterance("Paracetamol add karo", rx.draft)[0];
  assert.ok(dup.requiresClarification && /already in this prescription.*update the existing one/.test(dup.clarificationQuestion!));
  assert.deepEqual(applyEditOperations(rx.draft, [dup]).draft, rx.draft);
  ok("ambiguous add-vs-update (medicine already present) asks for confirmation; nothing applied");
}
{
  const rx = rxOf("Paracetamol 500 mg ek goli din mein do baar, do din. Paracetamol 650 mg ek goli raat ko, teen din.");
  const q = parseEditUtterance("Paracetamol teen baar kar do", rx.draft)[0];
  assert.ok(q.requiresClarification && q.targetMedicineId === null && /Paracetamol 500 mg, Paracetamol 650 mg/.test(q.clarificationQuestion!));
  const pick = parseEditUtterance("Paracetamol 650 teen baar kar do", rx.draft)[0];
  assert.equal(pick.targetMedicineId, rx.draft.medicines[1].id); assert.equal(pick.requiresClarification, false);
  const rmq = parseEditUtterance("Paracetamol hata do", rx.draft)[0];
  assert.ok(rmq.requiresClarification && rmq.operation === "REMOVE_MEDICINE");
  ok("two medicines with similar names → “which one?” (with strengths); a spoken strength selects one line");
}
// ---------------------------------------------------------------- parchi-ai-mq3: consolidated clarification panel
const clarifyOp = (medId: string, field: "dose" | "frequency" | "duration_days" | "dosageForm" | "strength", value: string | number): EditOperation =>
  ({ id: `c-${field}`, operation: "CLARIFY_FIELD", targetMedicineId: medId, targetName: null, proposedMedicine: null, fieldChanges: [{ field, label: field, before: "—", after: String(value), value }], sourceUtterance: "panel", requiresClarification: false, clarificationQuestion: null, source: "local" });
{
  const rx = rxOf("Paracetamol din mein do baar. Dolo 650 ek goli raat ko, teen din.");
  const groups = collectClarifications(rx);
  const byTitle = Object.fromEntries(groups.map((g) => [g.title, g.items.map((i) => i.field)]));
  assert.deepEqual(byTitle["Paracetamol"], ["identity", "dosageForm", "strength", "dose", "duration_days"], "all missing details for one medicine together");
  assert.deepEqual(byTitle["Dolo 650 650 mg"], ["identity"], "known tablet (ek goli) + verified product: no form/strength/dose questions");
  assert.ok(groups.some((g) => g.medId === null && g.items[0].ackKeys.some((k) => k.startsWith("dup-paracetamol"))), "prescription-level duplicate ingredient, acknowledgeable");
  const formItem = groups[0].items.find((i) => i.field === "dosageForm")!;
  assert.equal(formItem.current, "—"); assert.ok(formItem.choices.some((c) => c.value === "tablet") && formItem.choices.some((c) => c.value === "syrup"));
  assert.ok(groups.every((g) => g.items.every((i) => i.label && i.provenance)), "every item has label + provenance");
  ok("missing details appear together, grouped by medicine (identity, form, strength, dose, duration); known tablet asks nothing extra");
}
{
  const rx = rxOf("Paracetamol din mein do baar.");
  const id = rx.draft.medicines[0].id;
  const before = collectClarifications(rx)[0].items.map((i) => i.field);
  assert.ok(before.includes("dosageForm"), "generic name alone keeps dosage form unresolved (no tablet assumption)");
  const step1 = { ...rx, draft: applyEditOperations(rx.draft, [clarifyOp(id, "dose", "1 tablet")]).draft };
  let fields = collectClarifications(step1)[0].items.map((i) => i.field);
  assert.ok(!fields.includes("dose") && !fields.includes("dosageForm"), "choosing '1 tablet' resolves dose AND form (doctor-established)");
  const step2 = { ...step1, draft: applyEditOperations(step1.draft, [clarifyOp(id, "duration_days", 5)]).draft };
  fields = collectClarifications(step2)[0].items.map((i) => i.field);
  assert.ok(!fields.includes("duration_days"));
  assert.equal(total(calculateQuantity(step2.draft.medicines[0])), "1 tablet × 2 times/day × 5 days = 10 tablets", "quantity recalculated live");
  ok("resolving a field removes its question immediately and recalculates quantity (no regeneration)");
}
{
  const rx = rxOf("Paracetamol 650 mg ek goli din mein do baar, do din.");
  const m = applyEditOperations(rx.draft, [clarifyOp(rx.draft.medicines[0].id, "dosageForm", "syrup")]).draft.medicines[0];
  assert.deepEqual([m.dosageForm, m.dosageFormSource, m.dose], ["syrup", "doctor_selected", null], "panel form choice clears an incompatible tablet dose");
  ok("choosing a dosage form in the panel never keeps a dose of another form");
}
// ---------------------------------------------------------------- parchi-ai-q8e: missing-strength catalogue suggestions
{
  const rx = rxOf("Paracetamol ek goli din mein do baar, paanch din.");
  const m = rx.draft.medicines[0];
  assert.equal(m.strength, null); assert.equal(m.dosageForm, "tablet");
  const item = collectClarifications(rx)[0].items.find((i) => i.field === "strength")!;
  assert.deepEqual(item.choices.map((c) => c.label), ["500 mg", "650 mg", "1000 mg"], "verified tablet strengths, lowest comparable first");
  assert.ok(item.choices.every((c) => c.kind === "documented" && c.note!.startsWith(STRENGTH_SUGGESTION_LABEL)), "labelled as catalogue suggestion needing confirmation");
  assert.match(item.provenance, /Catalogue suggestion, doctor confirmation required/);
  ok("missing strength shows verified options for the exact medicine + form, lowest first, labelled as suggestions");
}
{
  const rx = rxOf("Paracetamol ek goli din mein do baar, paanch din.");
  const id = rx.draft.medicines[0].id;
  assert.equal(rx.draft.medicines[0].strength, null, "no strength is prescribed by showing suggestions");
  assert.ok(collectClarifications(rx)[0].items.some((i) => i.field === "strength"), "strength still blocks confirmation until chosen");
  const chosen = { ...rx, draft: applyEditOperations(rx.draft, [clarifyOp(id, "strength", "650 mg")]).draft };
  assert.equal(chosen.draft.medicines[0].strength, "650 mg");
  assert.ok(!collectClarifications(chosen)[0].items.some((i) => i.field === "strength"), "explicit choice resolves the question");
  ok("no strength is prescribed until the doctor explicitly selects one");
}
{
  const none = (form: string | null, key: string) => strengthSuggestions({ dosageForm: form }, candidateByKey(key));
  assert.equal(none("syrup", "med:paracetamol").options.length, 0); assert.match(none("syrup", "med:paracetamol").reason!, /Strength needs doctor confirmation/);
  assert.equal(none("capsule", "med:amoxicillin").options.length, 0); assert.match(none("capsule", "med:amoxicillin").reason!, /Strength needs doctor confirmation/);
  assert.equal(none(null, "med:paracetamol").options.length, 0, "no cross-form listing before the form is known");
  assert.match(strengthSuggestions({ dosageForm: "tablet" }, null).reason!, /Strength needs doctor confirmation/);
  assert.deepEqual(none("tablet", "med:ibuprofen+paracetamol").options.map((o) => o.label), ["400 mg + 325 mg"], "combination compared only within its own ingredient set");
  assert.deepEqual(none("sachet", "med:ors").options.map((o) => o.label), ["20.5 g", "21 g", "21.8 g"]);
  const rx = rxOf("Amoxicillin ek capsule din mein teen baar, paanch din.");
  const it = collectClarifications(rx)[0].items.find((i) => i.field === "strength")!;
  assert.equal(it.choices.length, 0); assert.match(it.provenance, /Strength needs doctor confirmation/);
  ok("no verified compatible strength (other form, undocumented, unknown identity) → stays unresolved: “Strength needs doctor confirmation”");
}
// ---------------------------------------------------------------- parchi-ai-18x: one answer resolves several questions
{
  const rx = rxOf("Paracetamol 650 mg din mein do baar. Dolo 650 ek goli raat ko, teen din.");
  const pcm = rx.draft.medicines[0];
  const open = collectClarifications(rx);
  const pcmOpen = open.find((g) => g.medId === pcm.id)!.items.map((i) => i.field);
  assert.ok(pcmOpen.includes("dose") && pcmOpen.includes("duration_days") && pcmOpen.includes("dosageForm"));
  // Real panel context: Dolo 650 also has an open (identity) question, but only Paracetamol is missing dose/duration.
  const openFields = Object.fromEntries(open.flatMap((g) => (g.medId ? [[g.medId, g.items.map((i) => i.field)]] : [])));
  assert.ok(Object.keys(openFields).length === 2, "both medicines have open questions");
  const [op] = parseEditUtterance("Ek goli, din mein do baar, paanch din", rx.draft, { openFields });
  assert.equal(op.targetMedicineId, pcm.id); assert.equal(op.requiresClarification, false);
  assert.deepEqual(op.fieldChanges.map((f) => f.field).sort(), ["dose", "duration_days"], "frequency already set is not re-applied");
  const after = { ...rx, draft: applyEditOperations(rx.draft, [op]).draft };
  const left = collectClarifications(after).find((g) => g.medId === pcm.id)?.items.map((i) => i.field) ?? [];
  assert.ok(!left.includes("dose") && !left.includes("duration_days") && !left.includes("dosageForm"), "one answer cleared dose, duration and form");
  assert.equal(total(calculateQuantity(after.draft.medicines[0])), "1 tablet × 2 times/day × 5 days = 10 tablets");
  assert.deepEqual(after.draft.medicines[1], rx.draft.medicines[1], "other medicine untouched");
  ok("“Ek goli, din mein do baar, paanch din” resolves several open questions of the one medicine with open questions");
}
{
  const rx = rxOf("Paracetamol din mein do baar. Cetirizine din mein ek baar.");
  const amb = parseEditUtterance("Ek goli, paanch din", rx.draft)[0];
  assert.ok(amb.requiresClarification && /Which medicine are these details for/.test(amb.clarificationQuestion!), "no context → asks, never guesses");
  const named = parseEditUtterance("Cetirizine 10 mg ek goli paanch din", rx.draft)[0];
  assert.equal(named.targetMedicineId, rx.draft.medicines[1].id);
  assert.deepEqual(named.fieldChanges.map((f) => f.field).sort(), ["dose", "duration_days", "strength"]);
  const two = parseEditUtterance("Paracetamol ek goli paanch din aur Cetirizine ek goli teen din", rx.draft);
  assert.deepEqual(two.map((o) => [o.targetMedicineId, o.fieldChanges.length]), [[rx.draft.medicines[0].id, 2], [rx.draft.medicines[1].id, 2]]);
  ok("multi-field answers target the named medicine; unnamed with several candidates asks; two medicines in one sentence stay separate");
}
// ---------------------------------------------------------------- parchi-ai-avi: voice edits after confirmation
{
  const now = new Date().toISOString();
  let draft = parseTranscript("Paracetamol 650 mg ek goli din mein do baar khane ke baad, paanch din. Follow up 3 din.").draft;
  draft = { ...draft, diagnosis: "Fever", medicines: draft.medicines.map((m) => ({ ...confirmCandidate(m, viewMatch(m).effective!.key), timing: m.timing ?? "After food" })) };
  const base: Prescription = { id: "rx-avi", patientId: "p-avi", createdAt: now, updatedAt: now, status: "draft", source: "typed", parser: "deterministic", transcriptRaw: "", transcriptEdited: "", draft, unplaced: [], parserNotes: [], acknowledged: [], changes: [], confirmation: null, followUp: { status: "none", at: null }, revision: 0 };
  const c1 = planConfirm(base, [], [], { expectedFingerprint: fingerprint(base.draft), idempotencyKey: "k-avi-0001" }, now);
  assert.ok(c1.ok, JSON.stringify(!c1.ok && c1));
  const rev1 = structuredClone(c1.revision);
  const scheds1 = c1.writes.schedules;
  // Voice edit on the CONFIRMED prescription: previewed first (input untouched), then applied as a draft patch.
  const ops = parseEditUtterance("Paracetamol paanch din nahi, saat din", c1.rx.draft);
  const pv = previewEditOperations({ ...c1.rx, parser: "deterministic" }, ops);
  assert.equal(c1.rx.status, "confirmed", "preview does not reopen");
  assert.deepEqual(pv.medicines.map((m) => [total(m.quantityBefore!), total(m.quantityAfter!)]), [["1 tablet × 2 times/day × 5 days = 10 tablets", "1 tablet × 2 times/day × 7 days = 14 tablets"]]);
  const patched = planDraftPatch(c1.rx, [c1.revision], [], { draft: applyEditOperations(c1.rx.draft, ops).draft }, now, scheds1);
  assert.ok(patched.ok);
  assert.equal(patched.rx.status, "draft"); assert.equal(patched.rx.confirmation, null); assert.equal(patched.rx.reconfirmRequired, true);
  const old = patched.writes.revisions[0];
  assert.equal(old.status, "superseded"); assert.equal(old.supersededReason, "edited_after_confirmation");
  assert.deepEqual(old.medicines, rev1.medicines, "old revision content is immutable");
  assert.ok(patched.writes.schedules.every((s) => s.status !== "active"), "schedules of the old revision are superseded");
  // Renewed confirmation creates revision 2 from the edited draft only.
  const c2 = planConfirm(patched.rx, patched.writes.revisions, patched.writes.doseEvents, { expectedFingerprint: fingerprint(patched.rx.draft), idempotencyKey: "k-avi-0002" }, now, patched.writes.schedules);
  assert.ok(c2.ok); assert.equal(c2.revision.revision, rev1.revision + 1);
  assert.equal(c2.revision.medicines[0].durationDays, 7); assert.equal(rev1.medicines[0].durationDays, 5);
  ok("voice edit after confirmation: preview without reopening; applying reopens as draft, supersedes revision + schedules immutably; reconfirm → new revision");
}
// ---------------------------------------------------------------- parchi-ai-cqg: Gemini returns edit operations (fixtures, no network)
{
  const rx = rxOf("Paracetamol 650 mg ek goli din mein do baar, teen din. Cetirizine 10 mg ek goli raat ko, paanch din.");
  const [pcm, cet] = rx.draft.medicines;
  const nul = { medicine_id: null, field: null, new_value: null, stated_previous_value: null, add: null, evidence: null, clarification_question: null };
  const said = "Paracetamol teen din nahi paanch din, khane ke baad, aur Cetirizine hata do";
  const r = resolveAiOperations({ operations: [
    { ...nul, kind: "update", medicine_id: pcm.id, field: "duration_days", new_value: "5", stated_previous_value: "3", evidence: "teen din nahi paanch din" },
    { ...nul, kind: "update", medicine_id: pcm.id, field: "timing", new_value: "After food", evidence: "khane ke baad" },
    { ...nul, kind: "remove", medicine_id: cet.id, evidence: "Cetirizine hata do" },
  ] }, rx.draft, said, "fx");
  assert.equal(r.error, null); assert.equal(r.single, null);
  assert.deepEqual(r.ops.map((o) => [o.operation, o.targetMedicineId, o.fieldChanges.map((f) => f.field)]), [["UPDATE_MEDICINE", pcm.id, ["duration_days", "timing"]], ["REMOVE_MEDICINE", cet.id, []]], "same-line updates merged; removal separate");
  assert.ok(r.ops.every((o) => o.source === "gemini" && EditOperationSchema.safeParse(o).success));
  const out = applyEditOperations(rx.draft, r.ops).draft;
  assert.deepEqual(out.medicines.map((m) => [m.name, m.duration_days, m.timing]), [["Paracetamol", 5, "After food"]]);
  ok("Gemini multi-operation response → validated operations through the one applier (merge same line, remove separate)");
}
{
  const rx = rxOf("Paracetamol 650 mg ek goli din mein do baar, teen din.");
  const pcm = rx.draft.medicines[0];
  const nul = { medicine_id: null, field: null, new_value: null, stated_previous_value: null, add: null, evidence: null, clarification_question: null };
  const said = "पैरासिटामोल दिन में एक ही बार, और एक दवा जोड़ दो पैंटोप्राज़ोल 40 mg सुबह खाली पेट पाँच दिन";
  const r = resolveAiOperations({ operations: [
    { ...nul, kind: "update", medicine_id: pcm.id, field: "frequency", new_value: FREQUENCIES.find((f) => /once/i.test(f.label))!.label, evidence: "पैरासिटामोल दिन में एक ही बार" },
    { ...nul, kind: "add", evidence: "एक दवा जोड़ दो पैंटोप्राज़ोल 40 mg सुबह खाली पेट पाँच दिन",
      add: { name: "Pantoprazole", strength: "40 mg", dose: null, dosage_form: null, frequency: "made-up", timing: "Empty stomach", duration_days: 5 } },
  ] }, rx.draft, said, "fx");
  assert.equal(r.ops.length, 2);
  const add = r.ops[1];
  assert.equal(add.operation, "ADD_MEDICINE");
  assert.deepEqual([add.proposedMedicine!.name, add.proposedMedicine!.strength, add.proposedMedicine!.dose, add.proposedMedicine!.frequency], ["Pantoprazole", "40 mg", null, null], "unknown vocabulary dropped, nothing invented");
  const out = applyEditOperations(rx.draft, r.ops).draft;
  assert.equal(out.medicines.length, 2); assert.match(out.medicines[0].frequency!, /once/i);
  ok("Devanagari response: update + add validated; non-vocabulary values left for the doctor, never guessed");
}
{
  const rx = rxOf("Paracetamol 650 mg ek goli din mein do baar, teen din.");
  const pcm = rx.draft.medicines[0];
  const nul = { medicine_id: null, field: null, new_value: null, stated_previous_value: null, add: null, evidence: null, clarification_question: null };
  const said = "Paracetamol paanch din";
  const bad = resolveAiOperations({ operations: [
    { ...nul, kind: "update", medicine_id: pcm.id, field: "duration_days", new_value: "5", evidence: "saat din" }, // not in utterance
    { ...nul, kind: "remove", medicine_id: "ghost-id", evidence: "Paracetamol" }, // unknown id
    { ...nul, kind: "clarify", clarification_question: "Which medicine?" },
    { ...nul, kind: "add", evidence: "Paracetamol", add: { name: "paracetamol", strength: null, dose: null, dosage_form: null, frequency: null, timing: null, duration_days: null } }, // duplicate
  ] }, rx.draft, said, "fx");
  assert.ok(bad.ops.every((o) => o.requiresClarification), "every unsafe proposal becomes a question");
  assert.equal(applyEditOperations(rx.draft, bad.ops).applied.length, 0);
  const noIntent = resolveAiOperations({ operations: [
    { ...nul, kind: "add", evidence: "Paracetamol paanch din", add: { name: "Amoxicillin", strength: null, dose: null, dosage_form: null, frequency: null, timing: null, duration_days: 7 } },
    { ...nul, kind: "remove", medicine_id: pcm.id, evidence: "Paracetamol paanch din" },
  ] }, rx.draft, said, "fx");
  assert.ok(noIntent.ops.every((o) => o.requiresClarification), "add/remove need explicit spoken intent (live: “Amoxicillin saat din” was proposed as ADD)");
  const two = rxOf("Paracetamol 650 mg ek goli din mein do baar, teen din. Cetirizine 10 mg ek goli raat ko, teen din.");
  const unnamed = resolveAiOperations({ operations: [{ ...nul, kind: "update", medicine_id: two.draft.medicines[0].id, field: "duration_days", new_value: "5", evidence: "paanch din" }] }, two.draft, "dawai paanch din aur chalani hai", "fx");
  assert.ok(unnamed.ops[0].requiresClarification, "Gemini may not pick a line the doctor never named (live: “dawai paanch din…”)");
  const ctx = resolveAiOperations({ operations: [{ ...nul, kind: "update", medicine_id: two.draft.medicines[0].id, field: "duration_days", new_value: "5", evidence: "paanch din" }] }, two.draft, "paanch din", "fx", { [two.draft.medicines[0].id]: ["duration_days"] });
  assert.ok(ctx.single?.ok, "…unless it is the only line with open questions");
  assert.match(resolveAiOperations({ operations: [{ kind: "delete_everything" }] }, rx.draft, said, "fx").error!, /did not match/);
  assert.match(resolveAiOperations({ operations: [] }, rx.draft, said, "fx").error!, /No specific change/);
  const one = resolveAiOperations({ operations: [{ ...nul, kind: "update", medicine_id: pcm.id, field: "duration_days", new_value: "5", stated_previous_value: "2", evidence: "paanch din" }] }, rx.draft, said, "fx");
  assert.ok(one.single && !one.single.ok && one.single.clarify, "stated old value mismatch still caught by the single validator");
  ok("untraceable evidence, unknown ids, duplicates, bad schema, wrong old value → clarification or rejection, nothing applied");
}
console.log(`EDIT OPERATION CHECKS PASSED (${n})`);
