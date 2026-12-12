import { z } from "zod";
import { CORRECTION_FIELDS, resolveAiCorrection } from "./correctionAi";
import type { CorrectionResult } from "../correction";
import { correctionToOperation, type EditOperation, type ProposedMedicine } from "../edits/operations";
import { hasAddIntent, hasRemoveIntent, resolveTargets } from "../edits/parse";
import { DOSAGE_FORMS } from "../medicines/form";
import { slotLabel } from "../medicines/quantity";
import type { DraftState } from "../types";
import { FREQUENCIES, TIMINGS } from "../vocab";

/**
 * What Gemini returns for a doctor's spoken edit: a LIST of independent operations (parchi-ai-cqg).
 * Gemini only proposes. Every operation is re-validated here against the CURRENT draft by the same deterministic rules
 * as the offline parser (ids must exist, values must be from the controlled vocabularies, evidence must be a span of
 * what was said); anything that fails becomes a clarification, never a guessed change.
 */
const AddSchema = z.object({
  name: z.string().min(1).max(120),
  strength: z.string().max(40).nullable(),
  dose: z.string().max(40).nullable(),
  dosage_form: z.string().max(30).nullable(),
  frequency: z.string().max(60).nullable(),
  timing: z.string().max(40).nullable(),
  duration_days: z.number().int().nullable(),
});
export const AiEditOpSchema = z.object({
  kind: z.enum(["update", "add", "remove", "clarify"]),
  medicine_id: z.string().max(64).nullable(),
  field: z.enum(CORRECTION_FIELDS).nullable(),
  new_value: z.string().max(120).nullable(),
  stated_previous_value: z.string().max(120).nullable(),
  add: AddSchema.nullable(),
  evidence: z.string().max(500).nullable(),
  clarification_question: z.string().max(300).nullable(),
});
export const AiEditOpsSchema = z.object({ operations: z.array(AiEditOpSchema).max(8) });
export type AiEditOp = z.infer<typeof AiEditOpSchema>;

export interface ResolvedAiOps {
  /** Previewable operations (clarifications included, flagged requiresClarification). */
  ops: EditOperation[];
  /** When the answer is exactly one field update: the detailed single-correction result (keeps the evidence UI). */
  single: CorrectionResult | null;
  error: string | null;
}

const norm = (s: string) => s.normalize("NFC").toLowerCase().replace(/[\s.,;:!?।'"“”‘’()-]+/g, " ").trim();
const traced = (evidence: string | null, utterance: string) => !!evidence && norm(evidence).length > 0 && norm(utterance).includes(norm(evidence));
let seq = 0;
const opId = () => `ai-${Date.now().toString(36)}-${(seq++).toString(36)}`;

function clarify(question: string, utterance: string, model: string, evidence?: string | null): EditOperation {
  return { id: opId(), operation: "UPDATE_MEDICINE", targetMedicineId: null, targetName: null, proposedMedicine: null, fieldChanges: [], sourceUtterance: utterance.slice(0, 1000),
    source: "gemini", model, evidence: evidence ?? undefined, requiresClarification: true, clarificationQuestion: question };
}

/** Only controlled values survive; anything else is left empty for the doctor to fill in the clarification panel. */
function proposed(a: z.infer<typeof AddSchema>, evidence: string): ProposedMedicine {
  const freq = a.frequency ? FREQUENCIES.find((f) => f.label === a.frequency)?.label ?? slotLabel(a.frequency) : null;
  const form = DOSAGE_FORMS.find((f) => f === a.dosage_form?.trim().toLowerCase()) ?? null;
  return {
    name: a.name.trim(),
    strength: a.strength && /\d/.test(a.strength) && /(mg|mcg|g|ml|iu|%)/i.test(a.strength) ? a.strength.trim() : null,
    dose: a.dose?.trim() || null,
    dosageForm: form,
    frequency: freq,
    timing: TIMINGS.find((t) => t.label === a.timing)?.label ?? null,
    duration_days: a.duration_days && a.duration_days > 0 && a.duration_days <= 365 ? a.duration_days : null,
    spoken: evidence.slice(0, 200),
  };
}

/**
 * With several lines, an update must name its medicine: in romanised speech the name has to be findable by the offline
 * matcher (Devanagari names are trusted to Gemini's transliteration), unless the line is the only one with open questions.
 */
function targetSupported(id: string | null, d: DraftState, utterance: string, openFields?: Record<string, string[]>): boolean {
  if (!id || d.medicines.length <= 1) return true;
  if (/[\u0900-\u097F]/.test(utterance)) return true;
  if (resolveTargets(utterance, d).some((m) => m.id === id)) return true;
  const open = Object.keys(openFields ?? {});
  return open.length === 1 && open[0] === id;
}

export function resolveAiOperations(raw: unknown, d: DraftState, utterance: string, model: string, openFields?: Record<string, string[]>): ResolvedAiOps {
  const parsed = AiEditOpsSchema.safeParse(raw);
  if (!parsed.success) return { ops: [], single: null, error: "Gemini's answer did not match the edit-operation format. Nothing was changed." };
  const list = parsed.data.operations;
  if (!list.length) return { ops: [], single: null, error: "No specific change was found in what was said. Name the medicine and the new value." };

  const ops: EditOperation[] = [];
  let single: CorrectionResult | null = null;
  const touched = new Set<string>();
  for (const a of list) {
    if (a.kind === "clarify") { ops.push(clarify(a.clarification_question || "Please say which medicine and what should change.", utterance, model)); continue; }
    if (!traced(a.evidence, utterance)) { ops.push(clarify("A proposed change could not be traced to what was said. Please say it again.", utterance, model)); continue; }

    if (a.kind === "remove") {
      if (!hasRemoveIntent(utterance)) { ops.push(clarify("Should a medicine be removed? Say it explicitly, e.g. “Cetirizine hata do”.", utterance, model, a.evidence)); continue; }
      const med = d.medicines.find((m) => m.id === a.medicine_id);
      if (!med) { ops.push(clarify("Which medicine should be removed? It did not clearly match one line in the draft.", utterance, model, a.evidence)); continue; }
      if (touched.has(med.id)) { ops.push(clarify(`${med.name ?? "This medicine"} is both changed and removed in one sentence. Which did you mean?`, utterance, model, a.evidence)); continue; }
      touched.add(med.id);
      ops.push({ id: opId(), operation: "REMOVE_MEDICINE", targetMedicineId: med.id, targetName: med.name, proposedMedicine: null, fieldChanges: [],
        sourceUtterance: utterance.slice(0, 1000), source: "gemini", model, evidence: a.evidence!, requiresClarification: false, clarificationQuestion: null });
      continue;
    }

    if (a.kind === "add") {
      if (!hasAddIntent(utterance)) {
        ops.push(clarify(`${a.add?.name ?? "That medicine"} is not in this prescription. To add it, say so explicitly, e.g. “${a.add?.name ?? "Amoxicillin"} add karo …”.`, utterance, model, a.evidence));
        continue;
      }
      if (!a.add) { ops.push(clarify("Which medicine should be added?", utterance, model, a.evidence)); continue; }
      const p = proposed(a.add, a.evidence!);
      const dup = d.medicines.find((m) => m.name && norm(m.name) === norm(p.name));
      if (dup) { ops.push(clarify(`${dup.name} is already in this prescription. Add a second ${p.name} line, or update the existing one?`, utterance, model, a.evidence)); continue; }
      ops.push({ id: opId(), operation: "ADD_MEDICINE", targetMedicineId: null, targetName: null, proposedMedicine: p, fieldChanges: [],
        sourceUtterance: utterance.slice(0, 1000), source: "gemini", model, evidence: a.evidence!, requiresClarification: false, clarificationQuestion: null });
      continue;
    }

    // update: exactly the existing single-correction validator, then the same bridge as the offline path.
    if (a.medicine_id && list.some((o) => o.kind === "remove" && o.medicine_id === a.medicine_id)) { ops.push(clarify("A medicine is both changed and removed in one sentence. Which did you mean?", utterance, model, a.evidence)); continue; }
    if (a.field !== "follow_up_days" && !targetSupported(a.medicine_id, d, utterance, openFields)) {
      ops.push(clarify(`Which medicine should change? Name it, e.g. “${d.medicines[0]?.name ?? "Paracetamol"} …”.`, utterance, model, a.evidence)); continue;
    }
    const r = resolveAiCorrection({ status: "change", medicine_id: a.medicine_id, field: a.field, new_value: a.new_value, stated_previous_value: a.stated_previous_value, evidence: a.evidence, clarification_question: null }, d, utterance, model);
    if (r.ok && r.medId) touched.add(r.medId);
    ops.push(r.ok ? correctionToOperation(r, utterance, d) : clarify(r.error ?? "Please say the change again.", utterance, model, a.evidence));
    if (list.length === 1) single = r;
  }
  // Merge several updates of the SAME line into one operation (one preview row, one apply).
  const merged: EditOperation[] = [];
  for (const o of ops) {
    const prev = o.operation === "UPDATE_MEDICINE" && !o.requiresClarification && o.targetMedicineId
      ? merged.find((m) => m.operation === "UPDATE_MEDICINE" && !m.requiresClarification && m.targetMedicineId === o.targetMedicineId) : undefined;
    if (prev) prev.fieldChanges = [...prev.fieldChanges.filter((f) => !o.fieldChanges.some((g) => g.field === f.field)), ...o.fieldChanges];
    else merged.push(o);
  }
  return { ops: merged, single, error: null };
}
