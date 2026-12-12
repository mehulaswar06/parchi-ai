/**
 * Structured prescription edit operations — the single model for every voice/text change to a draft.
 *
 *   ADD_MEDICINE      add a NEW medicine line (never replaces an existing one)
 *   UPDATE_MEDICINE   change fields of ONE existing line, addressed by its stable id (never by array position)
 *   REMOVE_MEDICINE   remove ONE existing line by id (needs explicit doctor confirmation in the preview)
 *   CLARIFY_FIELD     resolve an open/uncertain field (e.g. dosage form) of one line
 *
 * Operations are only PROPOSALS: they are previewed (field diffs + quantity before/after) and applied by
 * applyEditOperations(), the one place that recomputes derived fields (catalogue match, dosage form provenance,
 * course quantity, validation blockers). Unchanged medicines and fields are never touched.
 */
import { z } from "zod";
import type { CorrectionResult } from "../correction";
import { refreshMatch, viewMatch } from "../medicines/draftMatch";
import { applyForm, setFormByDoctor } from "../medicines/form";
import { calculateQuantity, type QuantityResult } from "../medicines/quantity";
import type { DraftMedicine, DraftState } from "../types";
import { blockers, validateDraft } from "../validate";

export const EDIT_OPERATIONS = ["ADD_MEDICINE", "UPDATE_MEDICINE", "REMOVE_MEDICINE", "CLARIFY_FIELD"] as const;
export type EditOperationKind = (typeof EDIT_OPERATIONS)[number];

/** Medicine-level fields an operation may change, plus the prescription-level follow-up. */
export const EDITABLE_FIELDS = ["name", "strength", "dose", "dosageForm", "frequency", "timing", "duration_days", "follow_up_days"] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];
const MEDICINE_FIELDS: EditableField[] = ["name", "strength", "dose", "dosageForm", "frequency", "timing", "duration_days"];

export const FIELD_LABELS: Record<EditableField, string> = {
  name: "Medicine name", strength: "Strength", dose: "Units per dose", dosageForm: "Dosage form",
  frequency: "Frequency", timing: "Food timing", duration_days: "Duration", follow_up_days: "Follow-up",
};

const FieldValue = z.union([z.string().max(300), z.number().int().positive().max(3650), z.null()]);
export const FieldChangeSchema = z.object({
  field: z.enum(EDITABLE_FIELDS),
  label: z.string().max(60),
  before: z.string().max(300),
  after: z.string().max(300),
  value: FieldValue,
});
export type FieldChange = z.infer<typeof FieldChangeSchema>;

/** A new medicine line proposed by ADD_MEDICINE (only dictated values; everything else stays null). */
export const ProposedMedicineSchema = z.object({
  name: z.string().min(1).max(120),
  strength: z.string().max(60).nullable(),
  dose: z.string().max(60).nullable(),
  dosageForm: z.string().max(30).nullable(),
  frequency: z.string().max(80).nullable(),
  timing: z.string().max(60).nullable(),
  duration_days: z.number().int().positive().max(3650).nullable(),
  spoken: z.string().max(600),
});
export type ProposedMedicine = z.infer<typeof ProposedMedicineSchema>;

export const EditOperationSchema = z.object({
  id: z.string().min(1).max(64),
  operation: z.enum(EDIT_OPERATIONS),
  /** Stable DraftMedicine id. null only for ADD_MEDICINE and prescription-level fields (follow_up_days). */
  targetMedicineId: z.string().max(64).nullable(),
  targetName: z.string().max(120).nullable(),
  proposedMedicine: ProposedMedicineSchema.nullable(),
  fieldChanges: z.array(FieldChangeSchema).max(10),
  sourceUtterance: z.string().max(1000),
  requiresClarification: z.boolean(),
  clarificationQuestion: z.string().max(300).nullable(),
  source: z.enum(["local", "gemini"]),
  model: z.string().max(80).optional(),
  evidence: z.string().max(500).optional(),
  notice: z.string().max(400).optional(),
}).superRefine((op, ctx) => {
  const bad = (message: string) => ctx.addIssue({ code: "custom", message });
  if (op.operation === "ADD_MEDICINE" && (!op.proposedMedicine || op.targetMedicineId)) bad("ADD_MEDICINE needs proposedMedicine and no target");
  if (op.operation !== "ADD_MEDICINE" && op.proposedMedicine) bad("only ADD_MEDICINE carries proposedMedicine");
  if (op.operation === "REMOVE_MEDICINE" && (!op.targetMedicineId || op.fieldChanges.length)) bad("REMOVE_MEDICINE needs a target and no field changes");
  if ((op.operation === "UPDATE_MEDICINE" || op.operation === "CLARIFY_FIELD") && !op.requiresClarification) {
    if (!op.fieldChanges.length) bad("UPDATE/CLARIFY need field changes");
    const prescriptionLevel = op.fieldChanges.every((c) => c.field === "follow_up_days");
    if (!prescriptionLevel && !op.targetMedicineId) bad("medicine field changes need a target medicine id");
  }
  if (new Set(op.fieldChanges.map((c) => c.field)).size !== op.fieldChanges.length) bad("a field may change only once per operation");
});
export type EditOperation = z.infer<typeof EditOperationSchema>;

const opId = () => `op-${Math.random().toString(36).slice(2, 10)}`;

// ------------------------------------------------------------------ apply (the one place derived fields are recomputed)

export type ApplyResult = { draft: DraftState; applied: string[]; rejected: { id: string; reason: string }[] };

function applyFieldChanges(m: DraftMedicine, changes: FieldChange[]): DraftMedicine {
  let next: DraftMedicine = { ...m };
  const touched = new Set(changes.map((c) => c.field));
  for (const c of changes) {
    if (c.field === "follow_up_days") continue;
    (next as unknown as Record<string, unknown>)[c.field] = c.value;
  }
  next.clarify = next.clarify.filter((x) => !touched.has(x.field as EditableField));
  // A chosen form clears an incompatible dose (never converted), unless the same operation also sets the dose.
  if (touched.has("dosageForm")) next = touched.has("dose") ? { ...next, dosageFormSource: next.dosageForm ? "doctor_selected" : "unresolved" } : setFormByDoctor(next, next.dosageForm ?? null);
  if (touched.has("strength")) next.notes = next.notes.filter((n) => !n.startsWith("Unit not spoken"));
  // Derived recomputation, in dependency order: identity (name/strength) -> dosage form -> (quantity/blockers are live).
  if (touched.has("name")) next = refreshMatch({ ...next, nameVerified: false });
  else if (touched.has("strength")) next = refreshMatch(next, { keepDecision: true });
  if (!touched.has("dosageForm") && (touched.has("dose") || touched.has("name") || touched.has("strength"))) next = applyForm(next, viewMatch(next).effective);
  return next;
}

function materialize(p: ProposedMedicine): DraftMedicine {
  const base: DraftMedicine = {
    id: Math.random().toString(36).slice(2, 10), name: p.name, strength: p.strength, dose: p.dose, frequency: p.frequency, timing: p.timing,
    duration_days: p.duration_days, catalogId: null, nameVerified: false, spoken: p.spoken, clarify: [], notes: [],
    dosageForm: p.dosageForm, dosageFormSource: p.dosageForm ? "explicitly_dictated" : "unresolved",
    match: { spokenName: p.name, selected: null, decision: "pending", rejected: [] },
  };
  const matched = refreshMatch(base);
  return p.dosageForm ? matched : applyForm(matched, viewMatch(matched).effective);
}

/**
 * Apply validated operations to a draft. Operations needing clarification, or naming a medicine id that is not in
 * the draft, are rejected (never guessed). Returns a NEW draft; the input is not mutated.
 */
export function applyEditOperations(draft: DraftState, ops: EditOperation[]): ApplyResult {
  let d: DraftState = structuredClone(draft);
  const applied: string[] = [];
  const rejected: ApplyResult["rejected"] = [];
  for (const raw of ops) {
    const parsed = EditOperationSchema.safeParse(raw);
    if (!parsed.success) { rejected.push({ id: raw.id, reason: `invalid operation: ${parsed.error.issues[0]?.message}` }); continue; }
    const op = parsed.data;
    if (op.requiresClarification) { rejected.push({ id: op.id, reason: op.clarificationQuestion ?? "needs clarification" }); continue; }
    const idx = op.targetMedicineId ? d.medicines.findIndex((m) => m.id === op.targetMedicineId) : -1;
    if (op.targetMedicineId && idx < 0) { rejected.push({ id: op.id, reason: "target medicine is no longer in the draft" }); continue; }
    switch (op.operation) {
      case "ADD_MEDICINE":
        d = { ...d, medicines: [...d.medicines, materialize(op.proposedMedicine!)] };
        break;
      case "REMOVE_MEDICINE":
        d = { ...d, medicines: d.medicines.filter((m) => m.id !== op.targetMedicineId) };
        break;
      default: {
        const followUp = op.fieldChanges.find((c) => c.field === "follow_up_days");
        if (followUp) d = { ...d, follow_up_days: followUp.value as number | null };
        const medChanges = op.fieldChanges.filter((c) => MEDICINE_FIELDS.includes(c.field));
        if (medChanges.length) d = { ...d, medicines: d.medicines.map((m, i) => (i === idx ? applyFieldChanges(m, medChanges) : m)) };
      }
    }
    applied.push(op.id);
  }
  return { draft: d, applied, rejected };
}

// ------------------------------------------------------------------ preview

export interface MedicinePreview {
  id: string; name: string; status: "added" | "removed" | "changed";
  quantityBefore: QuantityResult | null; quantityAfter: QuantityResult | null;
}
export interface EditPreview {
  draft: DraftState;
  medicines: MedicinePreview[];
  blockersBefore: number;
  blockersAfter: number;
  rejected: ApplyResult["rejected"];
}

/** What the draft would look like after the operations — for the doctor's preview. Nothing is persisted. */
export function previewEditOperations(rx: { draft: DraftState; unplaced: string[]; acknowledged: string[]; parser: "deterministic" | "ai" }, ops: EditOperation[]): EditPreview {
  const r = applyEditOperations(rx.draft, ops);
  const before = new Map(rx.draft.medicines.map((m) => [m.id, m]));
  const after = new Map(r.draft.medicines.map((m) => [m.id, m]));
  const medicines: MedicinePreview[] = [];
  for (const [id, m] of after) {
    const prev = before.get(id);
    if (!prev) medicines.push({ id, name: m.name ?? "New medicine", status: "added", quantityBefore: null, quantityAfter: calculateQuantity(m) });
    else if (JSON.stringify(prev) !== JSON.stringify(m)) medicines.push({ id, name: m.name ?? "", status: "changed", quantityBefore: calculateQuantity(prev), quantityAfter: calculateQuantity(m) });
  }
  for (const [id, m] of before) if (!after.has(id)) medicines.push({ id, name: m.name ?? "", status: "removed", quantityBefore: calculateQuantity(m), quantityAfter: null });
  const count = (draft: DraftState) => blockers(validateDraft({ draft, unplaced: rx.unplaced, acknowledged: rx.acknowledged, parser: rx.parser })).length;
  return { draft: r.draft, medicines, blockersBefore: count(rx.draft), blockersAfter: count(r.draft), rejected: r.rejected };
}

// ------------------------------------------------------------------ bridge from the existing single-field correction interpreters

const CORRECTION_TO_EDIT_FIELD: Partial<Record<string, EditableField>> = {
  name: "name", strength: "strength", dose: "dose", dosageForm: "dosageForm", frequency: "frequency", timing: "timing", duration_days: "duration_days", follow_up_days: "follow_up_days",
};

/**
 * Convert an existing CorrectionResult (offline parser or Gemini resolver) into an EditOperation.
 * A clarification / failure becomes an operation with requiresClarification = true (never applied).
 */
export function correctionToOperation(r: CorrectionResult, utterance: string, d: DraftState): EditOperation {
  const base = { id: opId(), proposedMedicine: null, sourceUtterance: utterance.slice(0, 1000), source: (r.source ?? "local") as "local" | "gemini", ...(r.model && { model: r.model }) };
  if (!r.ok) {
    return { ...base, operation: "UPDATE_MEDICINE", targetMedicineId: null, targetName: null, fieldChanges: [], requiresClarification: true, clarificationQuestion: r.error.slice(0, 300) };
  }
  const field = CORRECTION_TO_EDIT_FIELD[r.field as string];
  if (!field) {
    return { ...base, operation: "UPDATE_MEDICINE", targetMedicineId: r.medId, targetName: r.medName || null, fieldChanges: [], requiresClarification: true, clarificationQuestion: `Unsupported field "${String(r.field)}".` };
  }
  const value = (v: unknown) => (v === undefined ? null : (v as string | number | null));
  const changes: FieldChange[] = [{ field, label: FIELD_LABELS[field], before: r.before, after: r.after, value: value(r.value) }];
  for (const rel of r.related ?? []) {
    const f = CORRECTION_TO_EDIT_FIELD[rel.field as string];
    if (f && !changes.some((c) => c.field === f)) changes.push({ field: f, label: FIELD_LABELS[f], before: rel.before, after: rel.after, value: value(rel.value) });
  }
  const target = r.medId && d.medicines.some((m) => m.id === r.medId) ? r.medId : null;
  return {
    ...base,
    operation: field === "dosageForm" ? "CLARIFY_FIELD" : "UPDATE_MEDICINE",
    targetMedicineId: field === "follow_up_days" ? null : target,
    targetName: r.medName || null,
    fieldChanges: changes,
    requiresClarification: field !== "follow_up_days" && !target,
    clarificationQuestion: field !== "follow_up_days" && !target ? "Which medicine should change?" : null,
    ...(r.evidence && { evidence: r.evidence.slice(0, 500) }),
    ...(r.notice && { notice: r.notice.slice(0, 400) }),
  };
}
