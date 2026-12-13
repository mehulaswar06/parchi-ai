/**
 * Round 3 · smart updates — Gemini returns edit operations (parchi-ai-cqg). NO network: Gemini's answers are fixtures.
 * Gemini only proposes; every operation is re-validated deterministically against the current draft.
 *   npm run test:ai-edit
 */
import assert from "node:assert/strict";
import { z } from "zod";
import { AiEditOperationsSchema, correctionContext, type AiEditOperation } from "../lib/ai/correctionAi";
import { interpretWithAi, OFFLINE_DISABLED_NOTICE, type AiCall } from "../lib/edit/aiInterpret";
import { resolveAiOperations } from "../lib/edit/aiOperations";
import { applyEditOperations } from "../lib/edit/operations";
import { parseUtterance } from "../lib/edit/utterance";
import { calculateQuantity } from "../lib/medicines/quantity";
import { parseTranscript } from "../lib/parser";
import type { DraftState } from "../lib/types";

let n = 0;
const ok = (l: string) => { n++; console.log(`  ok ${String(n).padStart(2)}  ${l}`); };
const need = <T,>(x: T | null | undefined): T => { assert.ok(x); return x as T; };
const qty = (m: DraftState["medicines"][number]) => { const q = calculateQuantity(m); return q.status === "calculated" ? q.expression : q.message; };
const NO_MED = { name: null, strength: null, dose: null, dosage_form: null, frequency: null, timing: null, duration_days: null };
const upd = (id: string | null, evidence: string, changes: [string, string, string?][]): AiEditOperation => ({
  operation: "UPDATE_MEDICINE", medicine_id: id, medicine: null, evidence, clarification_question: null,
  changes: changes.map(([field, new_value, prev]) => ({ field: field as never, new_value, stated_previous_value: prev ?? null })),
});
const add = (evidence: string, medicine: Partial<typeof NO_MED>): AiEditOperation => ({ operation: "ADD_MEDICINE", medicine_id: null, medicine: { ...NO_MED, ...medicine }, changes: [], evidence, clarification_question: null });
const remove = (id: string | null, evidence: string): AiEditOperation => ({ operation: "REMOVE_MEDICINE", medicine_id: id, medicine: null, changes: [], evidence, clarification_question: null });
const clarify = (id: string | null, evidence: string, q: string): AiEditOperation => ({ operation: "CLARIFY_FIELD", medicine_id: id, medicine: null, changes: [], evidence, clarification_question: q });
const mkDraft = () => {
  const d = parseTranscript("Paracetamol 650 mg ek tablet din mein do baar, do din tak. Azithromycin 500 mg ek tablet din mein ek baar, teen din tak.").draft;
  return { d, para: d.medicines[0].id, azi: d.medicines[1].id };
};
const run = (raw: unknown, d: DraftState, said: string) => resolveAiOperations(raw, d, said, "fixture-model", { newId: () => "new1" });
const applyEdit = (d: DraftState, e: ReturnType<typeof run>[number]) => applyEditOperations(d, [need(e.operation)], { newId: () => "new1" }).draft;

// ---- schema: Gemini's response schema is an array of operations
{
  const js = z.toJSONSchema(AiEditOperationsSchema) as { type?: string; items?: unknown };
  assert.equal(js.type, "array");
  assert.ok(js.items);
  assert.ok(AiEditOperationsSchema.safeParse([upd("x", "e", [["frequency", "Once a day (OD)"]])]).success);
  assert.ok(!AiEditOperationsSchema.safeParse({ status: "change" }).success, "the old single-object shape is not accepted");
  assert.ok(!AiEditOperationsSchema.safeParse([{ operation: "DROP_TABLE" }]).success);
  assert.ok(!AiEditOperationsSchema.safeParse(Array.from({ length: 9 }, () => remove("x", "e"))).success, "at most 8 operations");
  ok("response schema = zod array of operations; wrong shapes and >8 operations are rejected");
  // Regression (live Gemini): the model OMITS null-valued fields instead of sending null.
  const sparse = AiEditOperationsSchema.safeParse([
    { operation: "UPDATE_MEDICINE", medicine_id: "m1", evidence: "teen baar", changes: [{ field: "frequency", new_value: "Three times a day (TDS)" }] },
    { operation: "ADD_MEDICINE", medicine_id: null, evidence: "Dolo 650 add karo", changes: [], medicine: { name: "Dolo", strength: "650 mg" } },
  ]);
  assert.ok(sparse.success, "omitted nullable fields default to null");
  if (sparse.success) { assert.equal(sparse.data[0].medicine, null); assert.equal(sparse.data[0].clarification_question, null); assert.equal(sparse.data[1].medicine?.dose, null); }
  ok("sparse Gemini output (omitted null fields) is accepted and defaulted");
}

// ---- multi-operation fixture (Hinglish): UPDATE + ADD, each independently previewable/applicable
{
  const { d, para } = mkDraft();
  const said = "Paracetamol teen baar kar do aur Amoxicillin 500 mg add karo";
  const before = structuredClone(d);
  const edits = run([
    upd(para, "Paracetamol teen baar kar do", [["frequency", "Three times a day (TDS)"]]),
    add("Amoxicillin 500 mg add karo", { name: "Amoxicillin", strength: "500 mg" }),
  ], d, said);
  assert.deepEqual(edits.map((e) => [e.status, e.operation?.operation, e.source]), [["ready", "UPDATE_MEDICINE", "gemini"], ["ready", "ADD_MEDICINE", "gemini"]]);
  assert.equal(edits[0].operation!.targetMedicineId, para);
  assert.equal(edits[1].operation!.proposedMedicine!.id, "new1", "a new line gets a server-generated id, never one from Gemini");
  const a = applyEdit(d, edits[0]);
  assert.equal(a.medicines.length, 2);
  assert.equal(qty(a.medicines[0]), "1 tablet × 3 times/day × 2 days = 6 tablets");
  assert.deepEqual(a.medicines[1], before.medicines[1]);
  const b = applyEdit(d, edits[1]);
  assert.equal(b.medicines.length, 3);
  assert.deepEqual(b.medicines.slice(0, 2), before.medicines, "ADD leaves existing lines untouched");
  assert.deepEqual(d, before);
  ok("multi-op (UPDATE + ADD) -> two ready edits, each applies on its own");
}

// ---- Devanagari fixture: evidence in Devanagari, ids and English values
{
  const { d, para, azi } = mkDraft();
  const said = "पैरासिटामोल अब दिन में तीन बार और अज़िथ्रोमाइसिन पाँच दिन तक";
  const edits = run([
    upd(para, "पैरासिटामोल अब दिन में तीन बार", [["frequency", "Three times a day (TDS)"]]),
    upd(azi, "अज़िथ्रोमाइसिन पाँच दिन तक", [["duration_days", "5"]]),
  ], d, said);
  assert.deepEqual(edits.map((e) => e.status), ["ready", "ready"]);
  assert.equal(edits[0].evidence, "पैरासिटामोल अब दिन में तीन बार");
  const after = applyEdit(applyEdit(d, edits[0]), edits[1]);
  assert.equal(after.medicines[0].frequency, "Three times a day (TDS)");
  assert.equal(after.medicines[0].duration_days, d.medicines[0].duration_days, "unmentioned field untouched");
  assert.equal(after.medicines[1].duration_days, 5);
  assert.equal(after.medicines[1].frequency, d.medicines[1].frequency);
  ok("Devanagari utterance -> two validated updates with Devanagari evidence");
}

// ---- multi-field operation for ONE medicine (18x via Gemini)
{
  const d = parseTranscript("Paracetamol 650 mg tablet. Cetirizine 10 mg tablet.").draft;
  const [para, cet] = d.medicines;
  const said = "Paracetamol ek goli, din mein do baar, paanch din";
  const [e] = run([upd(para.id, said, [["dose", "1 tablet"], ["frequency", "Twice a day (BD)"], ["duration_days", "5"]])], d, said);
  assert.equal(e.status, "ready");
  assert.equal(e.operation!.fieldChanges.length, 3);
  const after = applyEdit(d, e);
  assert.equal(qty(after.medicines[0]), "1 tablet × 2 times/day × 5 days = 10 tablets");
  assert.deepEqual(after.medicines[1], cet);
  ok("one operation can carry several fields of one medicine; quantity recalculated; other line untouched");
}

// ---- Gemini cannot get a bad proposal through
{
  const { d, para, azi } = mkDraft();
  const before = structuredClone(d);
  const said = "Paracetamol teen baar kar do";
  const good = upd(para, said, [["frequency", "Three times a day (TDS)"]]);
  const reject = (label: string, ops: unknown, s = said, re?: RegExp) => {
    const edits = run(ops, d, s);
    assert.ok(edits.length >= 1 && edits.every((e) => e.status === "error" && e.operation === null), `${label}: rejected`);
    if (re) assert.match(edits[0].error ?? "", re, label);
  };
  reject("evidence not in the utterance", [{ ...good, evidence: "Paracetamol saat baar" }], said, /traced/);
  reject("empty evidence", [{ ...good, evidence: "" }], said, /traced/);
  reject("unknown medicine id", [{ ...good, medicine_id: "nope" }], said, /Which medicine/);
  reject("id of another medicine while the speech names Paracetamol", [{ ...good, medicine_id: azi }], said, /names Paracetamol/);
  reject("frequency not a standard label", [upd(para, said, [["frequency", "thrice daily whenever"]])], said);
  reject("timing not a label", [upd(para, said, [["timing", "sometime"]])]);
  reject("duration out of range", [upd(para, "Paracetamol 900 din", [["duration_days", "900"]])], "Paracetamol 900 din");
  reject("duration not a number", [upd(para, said, [["duration_days", "kuch din"]])]);
  reject("stated previous value contradicts the draft", [upd(para, "Paracetamol sat din nahi, paanch din", [["duration_days", "5", "7"]])], "Paracetamol sat din nahi, paanch din", /Nothing was changed/);
  reject("same field twice", [upd(para, said, [["frequency", "Three times a day (TDS)"], ["frequency", "Once a day (OD)"]])]);
  reject("follow-up mixed with a medicine field", [upd(para, "Paracetamol paanch din, follow up saat din", [["duration_days", "5"], ["follow_up_days", "7"]])], "Paracetamol paanch din, follow up saat din");
  reject("update with no changes", [upd(para, said, [])]);
  reject("dose that is not a dose", [upd(para, "Paracetamol bahut sari", [["dose", "lots"]])], "Paracetamol bahut sari");
  reject("no-op change (already the value)", [upd(para, "Paracetamol do baar", [["frequency", "Twice a day (BD)"]])], "Paracetamol do baar", /already/);
  reject("REMOVE nobody asked for", [remove(para, "Paracetamol teen baar")], "Paracetamol teen baar", /did not ask to remove/);
  reject("REMOVE of a line that was not named", [remove(azi, "hata do")], "Paracetamol hata do aur hata do", /not named|Which medicine/);
  reject("REMOVE of a missing id", [remove("ghost", "Paracetamol hata do")], "Paracetamol hata do", /not in the draft/);
  reject("ADD of a medicine never said", [add("Paracetamol teen baar", { name: "Warfarin" })], said, /could not be found/);
  reject("ADD of a medicine already in the draft", [add("Paracetamol add karo", { name: "Paracetamol" })], "Paracetamol add karo", /already in this prescription/);
  reject("ADD with a bad frequency", [add("Amoxicillin add karo", { name: "Amoxicillin", frequency: "often" })], "Amoxicillin add karo");
  reject("ADD with no name", [add("kuch add karo", { name: null })], "kuch add karo");
  reject("not an array", { status: "change" });
  reject("empty array", [], said, /No specific edit/);
  reject("malformed element", [{ operation: "UPDATE_MEDICINE" }]);
  reject("CLARIFY is a question, never a change", [clarify(null, said, "Which medicine?")], said, /Which medicine/);
  assert.deepEqual(d, before, "the draft is never mutated");
  ok("25 bad proposals (evidence, ids, values, removals, adds, shapes) are each rejected with nothing changed");
}

// ---- partial validity and cross-operation conflicts
{
  const { d, para, azi } = mkDraft();
  const said = "Paracetamol teen baar kar do aur Azithromycin ko hata do";
  const edits = run([
    upd(para, "Paracetamol teen baar kar do", [["frequency", "Three times a day (TDS)"]]),
    upd(azi, "Azithromycin ko hata do", [["duration_days", "5"]]),
    remove(azi, "Azithromycin ko hata do"),
  ], d, said);
  assert.deepEqual(edits.map((e) => e.status), ["ready", "ready", "error"], "a REMOVE conflicting with an earlier edit of the same line is refused");
  const rm = run([remove(azi, "Azithromycin ko hata do")], d, said)[0];
  assert.equal(rm.status, "ready");
  const refused = applyEditOperations(d, [need(rm.operation)]);
  assert.equal(refused.draft.medicines.length, 2, "REMOVE still needs explicit confirmation to apply");
  assert.equal(applyEditOperations(d, [{ ...need(rm.operation), confirmed: true }]).draft.medicines.length, 1);
  const dup = run([upd(para, "Paracetamol teen baar", [["frequency", "Three times a day (TDS)"]]), upd(para, "Paracetamol teen baar", [["frequency", "Once a day (OD)"]])], d, "Paracetamol teen baar");
  assert.deepEqual(dup.map((e) => e.status), ["ready", "error"], "two edits to the same field are not both accepted");
  ok("one bad operation does not block valid ones; conflicting operations and unconfirmed removals are held back");
}

// ---- follow-up and form changes keep the existing related-field rules
{
  const { d } = mkDraft();
  const [f] = run([upd(null, "सात दिन बाद दिखाना", [["follow_up_days", "7"]])], d, "सात दिन बाद दिखाना");
  assert.equal(f.status, "ready");
  assert.equal(applyEdit(d, f).follow_up_days, 7);
  const [g] = run([upd(d.medicines[0].id, "Paracetamol tablet nahi, syrup hai", [["dosage_form", "syrup"]])], d, "Paracetamol tablet nahi, syrup hai");
  assert.equal(g.status, "ready");
  assert.deepEqual(g.operation!.fieldChanges.map((c) => c.field), ["dosageForm", "dose"], "a countable dose is cleared when the form becomes a liquid");
  ok("follow-up days and dosage-form changes (with dependent dose) go through the same validator");
}

// ---- interpreter: AI first, offline fallback with a visible notice
(async () => {
  const { d, para } = mkDraft();
  const said = "Paracetamol teen baar kar do";
  const calls: string[] = [];
  const okCall: AiCall = async (s, ctx) => { calls.push(JSON.stringify(ctx)); assert.equal(s, said); return { ok: true, operations: [upd(para, said, [["frequency", "Three times a day (TDS)"]])], model: "fixture-model" }; };
  const good = await interpretWithAi({ said, draft: d, aiEnabled: true, call: okCall });
  assert.ok(good.ok && good.edits[0].status === "ready" && good.model === "fixture-model");
  assert.ok(!calls[0].includes("transcript") && JSON.stringify(correctionContext(d)) === calls[0], "only medicine lines and follow-up are sent");

  const off = await interpretWithAi({ said, draft: d, aiEnabled: false, call: async () => { throw new Error("must not be called"); } });
  assert.deepEqual(off, { ok: false, notice: OFFLINE_DISABLED_NOTICE });
  const failed = await interpretWithAi({ said, draft: d, aiEnabled: true, call: async () => ({ ok: false, error: "Gemini quota or rate limit reached." }) });
  assert.ok(!failed.ok && /AI unavailable \(Gemini quota/.test(failed.notice) && /offline/.test(failed.notice));
  const thrown = await interpretWithAi({ said, draft: d, aiEnabled: true, call: async () => { throw new Error("net down"); } });
  assert.ok(!thrown.ok && /AI unavailable/.test(thrown.notice));
  const garbage = await interpretWithAi({ said, draft: d, aiEnabled: true, call: async () => ({ ok: true, operations: { status: "change" }, model: "m" }) });
  assert.ok(!garbage.ok && /edit format/.test(garbage.notice));
  // and the deterministic parser it falls back to still understands the utterance
  const fallback = parseUtterance(said, d);
  assert.equal(fallback[0].status, "ready");
  assert.deepEqual(fallback[0].operation!.fieldChanges, [{ field: "frequency", value: "Three times a day (TDS)" }]);
  ok("AI first; disabled / failing / unreadable AI -> { ok:false, visible notice } and the offline parser takes over");

  console.log(`\n${n} AI edit-operation checks passed (fixtures only; no network)`);
})();
