import { findMentions, lookupExact } from "../catalog";
import { AiEditOperationSchema, resolveAiCorrection, type AiEditOperation } from "../ai/correctionAi";
import { DOSAGE_FORMS, formsSpoken } from "../medicines/form";
import { parseDose, slotLabel } from "../medicines/quantity";
import { uid } from "../parser";
import type { DraftState } from "../types";
import { FREQUENCIES, TIMINGS } from "../vocab";
import { REMOVE_RE, namedLines } from "./medicineEdit";
import { EditOperationSchema, previewEditOperations, type EditField, type EditOperation } from "./operations";
import type { UtteranceEdit } from "./utterance";

/**
 * parchi-ai-cqg: Gemini only PROPOSES. Each proposed operation is validated here, deterministically, against the CURRENT draft:
 *  - the shape (zod), the cited evidence (must appear in what was said), and every id (must be a line that exists now);
 *  - every value through the same normalisers the single-correction path uses (frequency/timing labels, days, strength, dose, form);
 *  - a REMOVE must be an actual removal request naming that line; an ADD must name a medicine that was actually said;
 *  - the final operation must preview cleanly through previewEditOperations (the one apply path).
 * Anything that fails becomes an error edit (nothing is changed) rather than a guess. Valid ones become UtteranceEdits, so the
 * doctor previews and approves each separately, exactly like the offline parser's output.
 */
const norm = (s: string) => s.normalize("NFC").toLowerCase().replace(/[\s.,;:!?।'"“”‘’()-]+/g, " ").trim();
const mk = (i: number, text: string, kind: UtteranceEdit["kind"]): UtteranceEdit => ({ key: `ai-${i}`, text, kind, status: "error", operation: null, question: null, options: [], error: null, source: "gemini" });
const fail = (e: UtteranceEdit, error: string): UtteranceEdit => ({ ...e, status: "error", error });
const KIND = { ADD_MEDICINE: "add", UPDATE_MEDICINE: "update", REMOVE_MEDICINE: "remove", CLARIFY_FIELD: "clarify" } as const;
const toEditField = (f: string): EditField => (f === "dosage_form" ? "dosageForm" : (f as EditField));

function resolveOne(op: AiEditOperation, i: number, d: DraftState, transcript: string, model: string, newId: () => string, claimed: Set<string>): UtteranceEdit {
  const evidence = op.evidence.trim();
  const e: UtteranceEdit = { ...mk(i, evidence || transcript, KIND[op.operation]), evidence };
  const ready = (operation: EditOperation): UtteranceEdit => {
    const pv = previewEditOperations(d, [operation], { newId })[0];
    return pv.status === "ok" ? { ...e, status: "ready", operation } : fail(e, pv.message ?? "This change could not be previewed against the current draft. Nothing was changed.");
  };

  if (op.operation === "CLARIFY_FIELD") return fail({ ...e, evidence: evidence || undefined }, op.clarification_question?.trim() || "Please say which medicine and which field you want to change.");
  if (!norm(evidence) || !norm(transcript).includes(norm(evidence))) return fail(e, "A proposed change could not be traced to what was said. Nothing was changed.");
  const medExists = (id: string | null) => (id ? d.medicines.find((m) => m.id === id) ?? null : null);

  if (op.operation === "REMOVE_MEDICINE") {
    const med = medExists(op.medicine_id);
    if (!med) return fail(e, "The medicine to remove is not in the draft. Nothing was changed.");
    if (!REMOVE_RE.test(evidence)) return fail(e, `A removal of ${med.name ?? "a medicine"} was proposed, but the doctor did not ask to remove anything. Nothing was changed.`);
    if (d.medicines.length > 1 && !namedLines(transcript, d).some((m) => m.id === med.id)) return fail(e, `Which medicine should be removed? ${med.name ?? "That line"} was not named. Nothing was changed.`);
    if (claimed.has(`remove:${med.id}`) || [...claimed].some((c) => c.startsWith(`${med.id}:`))) return fail(e, `${med.name ?? "This medicine"} is already changed by another edit in this utterance. Nothing was changed.`);
    claimed.add(`remove:${med.id}`);
    return ready(EditOperationSchema.parse({ operation: "REMOVE_MEDICINE", targetMedicineId: med.id, sourceUtterance: evidence.slice(0, 500) }));
  }

  if (op.operation === "ADD_MEDICINE") {
    const p = op.medicine;
    const name = p?.name?.trim();
    if (!p || !name || name.length > 80) return fail(e, "A medicine to add was proposed without a usable name. Nothing was changed.");
    const entry = lookupExact(name);
    const traceable = norm(transcript).includes(norm(name)) || (!!entry && findMentions(transcript).some((m) => lookupExact(m.spoken)?.id === entry.id));
    if (!traceable) return fail(e, `${name} could not be found in what was said. Nothing was changed.`);
    if (!/\b(ek\s+aur|aur\s+ek|another|one\s+more|new|naya|nayi|dusra|second|एक\s+और|दूसरा|नया)\b/i.test(transcript) && namedLines(name, d).length)
      return fail(e, `${name} is already in this prescription. Say which of its details to update, or say “another ${name}” to add a second line. Nothing was changed.`);
    const freq = p.frequency ? FREQUENCIES.find((f) => f.label === p.frequency)?.label ?? slotLabel(p.frequency) : null;
    if (p.frequency && !freq) return fail(e, `The frequency proposed for ${name} was not a standard option. Nothing was changed.`);
    const timing = p.timing ? TIMINGS.find((t) => t.label === p.timing)?.label ?? null : null;
    if (p.timing && !timing) return fail(e, `The food timing proposed for ${name} was not clear. Nothing was changed.`);
    const pd = p.dose ? parseDose(p.dose) : null;
    if (p.dose && (!pd?.qty || !pd.unit)) return fail(e, `The units per dose proposed for ${name} was not clear. Nothing was changed.`);
    if (p.duration_days !== null && !(p.duration_days > 0 && p.duration_days <= 365)) return fail(e, `The duration proposed for ${name} was not a sensible number of days. Nothing was changed.`);
    if (p.strength && !/\d/.test(p.strength)) return fail(e, `The strength proposed for ${name} had no number. Nothing was changed.`);
    // A form is only kept when it was actually spoken; it is never inferred from the product name.
    const wanted = p.dosage_form?.trim().toLowerCase() ?? "";
    const form = wanted && (DOSAGE_FORMS as readonly string[]).includes(wanted) && formsSpoken(transcript).some((f) => f.form === wanted) ? wanted : null;
    return ready(EditOperationSchema.parse({
      operation: "ADD_MEDICINE", targetMedicineId: null,
      proposedMedicine: { id: newId(), name, strength: p.strength?.trim() || null, dose: p.dose?.trim() || null, dosageForm: form, frequency: freq, timing, duration_days: p.duration_days },
      sourceUtterance: evidence.slice(0, 500),
    }));
  }

  // UPDATE_MEDICINE: every change is checked by the same validator as a single correction.
  if (!op.changes.length) return fail(e, "A change was proposed without saying what to change. Nothing was changed.");
  const fields = op.changes.map((c) => c.field);
  if (new Set(fields).size !== fields.length) return fail(e, "The same field was proposed twice in one change. Nothing was changed.");
  const followUp = fields.filter((f) => f === "follow_up_days").length;
  if (followUp && followUp !== fields.length) return fail(e, "Follow-up and medicine changes were mixed in one edit. Say them separately. Nothing was changed.");
  const med = followUp ? null : medExists(op.medicine_id);
  if (!followUp && !med) return fail(e, "Which medicine should change? The proposed change did not match a line in the draft. Nothing was changed.");

  const named = namedLines(evidence, d);
  if (med && named.length && !named.some((m) => m.id === med.id))
    return fail(e, `The change was proposed for ${med.name ?? "one medicine"}, but what was said names ${named.map((m) => m.name ?? "another medicine").join(", ")}. Nothing was changed.`);

  const primaries: { field: EditField; value: string | number | null }[] = [];
  const related: typeof primaries = [];
  for (const c of op.changes) {
    const r = resolveAiCorrection({ status: "change", medicine_id: med?.id ?? null, field: c.field, new_value: c.new_value, stated_previous_value: c.stated_previous_value, evidence, clarification_question: null }, d, transcript, model);
    if (!r.ok) return fail(e, r.error);
    primaries.push({ field: toEditField(r.field as string), value: r.value as string | number | null });
    for (const x of r.related ?? []) related.push({ field: toEditField(x.field as string), value: x.value as string | number | null });
  }
  const have = new Set(primaries.map((c) => c.field));
  const fieldChanges = [...primaries, ...related.filter((c) => !have.has(c.field))];
  const key = (f: EditField) => `${med?.id ?? "draft"}:${f}`;
  if (fieldChanges.some((c) => claimed.has(key(c.field))) || (med && claimed.has(`remove:${med.id}`))) return fail(e, "Another edit in this utterance already changes the same thing. Nothing was changed.");
  const out = ready(EditOperationSchema.parse({ operation: "UPDATE_MEDICINE", targetMedicineId: med?.id ?? null, fieldChanges, sourceUtterance: evidence.slice(0, 500) }));
  if (out.status === "ready") fieldChanges.forEach((c) => claimed.add(key(c.field)));
  return out;
}

/** `raw` is whatever the server returned. Anything that is not an array of operations yields a single "could not read" edit. */
export function resolveAiOperations(raw: unknown, draft: DraftState, transcript: string, model: string, opts: { newId?: () => string } = {}): UtteranceEdit[] {
  const newId = opts.newId ?? uid;
  if (!Array.isArray(raw)) return [fail(mk(0, transcript, "clarify"), "Gemini's answer did not match the edit format. Nothing was changed.")];
  if (!raw.length) return [fail(mk(0, transcript, "clarify"), "No specific edit was found in what was said. Name the medicine and the new value.")];
  const claimed = new Set<string>();
  return raw.slice(0, 8).map((item, i) => {
    const p = AiEditOperationSchema.safeParse(item);
    return p.success ? resolveOne(p.data, i, draft, transcript, model, newId, claimed) : fail(mk(i, transcript, "clarify"), "One proposed edit did not match the edit format. Nothing was changed.");
  });
}
