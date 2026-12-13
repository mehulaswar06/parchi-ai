import { z } from "zod";
import { refreshMatch, viewMatch } from "../medicines/draftMatch";
import { applyForm } from "../medicines/form";
import { calculateQuantity, type QuantityResult } from "../medicines/quantity";
import { uid } from "../parser";
import type { CorrectionResult } from "../correction";
import type { DraftMedicine, DraftState } from "../types";
import { validateDraft, blockers, type Issue } from "../validate";

/**
 * Structured, validated edits to a draft. Every edit (voice correction today; add/remove a medicine next) is an
 * EditOperation that targets a medicine by its STABLE id (never its array position), is previewed with
 * previewEditOperations, and is applied by the one pure applyEditOperations, which recomputes all derived fields.
 */
export const EDIT_OPERATIONS = ["ADD_MEDICINE", "UPDATE_MEDICINE", "REMOVE_MEDICINE", "CLARIFY_FIELD"] as const;

/** Editable fields: DraftMedicine fields plus the draft-level follow-up interval. */
export const EDIT_FIELDS = ["name", "strength", "dose", "dosageForm", "frequency", "timing", "duration_days", "follow_up_days"] as const;
export type EditField = (typeof EDIT_FIELDS)[number];

export const FieldChangeSchema = z.object({
  field: z.enum(EDIT_FIELDS),
  value: z.union([z.string(), z.number(), z.null()]),
});
export type FieldChange = z.infer<typeof FieldChangeSchema>;

export const ProposedMedicineSchema = z.object({
  id: z.string().max(64).optional(),
  name: z.string().nullable(),
  strength: z.string().nullable().default(null),
  dose: z.string().nullable().default(null),
  dosageForm: z.string().nullable().default(null),
  frequency: z.string().nullable().default(null),
  timing: z.string().nullable().default(null),
  duration_days: z.number().int().positive().nullable().default(null),
});
export type ProposedMedicine = z.infer<typeof ProposedMedicineSchema>;

export const EditOperationSchema = z.object({
  operation: z.enum(EDIT_OPERATIONS),
  /** Stable DraftMedicine.id. Null only for ADD_MEDICINE, draft-level follow_up_days changes, or a CLARIFY_FIELD whose medicine is unknown. */
  targetMedicineId: z.string().max(64).nullable(),
  proposedMedicine: ProposedMedicineSchema.nullable().default(null),
  fieldChanges: z.array(FieldChangeSchema).default([]),
  sourceUtterance: z.string().max(500).default(""),
  requiresClarification: z.boolean().default(false),
  clarificationQuestion: z.string().nullable().default(null),
  /** Explicit doctor confirmation. REMOVE_MEDICINE is previewed freely but only APPLIED when this is true. */
  confirmed: z.boolean().default(false),
}).superRefine((op, ctx) => {
  const bad = (message: string) => ctx.addIssue({ code: "custom", message });
  const followUpOnly = op.fieldChanges.length > 0 && op.fieldChanges.every((c) => c.field === "follow_up_days");
  if (op.operation === "ADD_MEDICINE") {
    if (!op.proposedMedicine) bad("ADD_MEDICINE needs proposedMedicine");
    if (op.targetMedicineId) bad("ADD_MEDICINE must not target an existing medicine");
  } else if (op.operation === "REMOVE_MEDICINE") {
    if (!op.targetMedicineId) bad("REMOVE_MEDICINE needs targetMedicineId");
  } else {
    if (op.operation === "UPDATE_MEDICINE" && !op.targetMedicineId && !followUpOnly) bad("UPDATE_MEDICINE needs targetMedicineId");
    if (op.operation === "UPDATE_MEDICINE" && !op.fieldChanges.length) bad("UPDATE_MEDICINE needs fieldChanges");
    if (op.operation === "UPDATE_MEDICINE" && op.requiresClarification) bad("an operation that requires clarification must be CLARIFY_FIELD");
  }
});
export type EditOperation = z.infer<typeof EditOperationSchema>;
export type EditOperationInput = z.input<typeof EditOperationSchema>;

const LABEL: Record<EditField, string> = {
  name: "Medicine name", strength: "Strength", dose: "Units per dose", dosageForm: "Dosage form", frequency: "Frequency", timing: "Food timing", duration_days: "Duration", follow_up_days: "Follow-up",
};
export const REENTER_DOSE = "— (re-enter for the new form)";
const show = (v: unknown, field: string) => (v === null || v === undefined || v === "" ? "—" : field === "duration_days" || field === "follow_up_days" ? `${v} days` : String(v));

export interface FieldDiff { field: EditField; label: string; before: string; after: string }
export interface QuantityDiff { before: QuantityResult; after: QuantityResult }
export interface OperationPreview {
  operation: EditOperation["operation"];
  status: "ok" | "needs_clarification" | "rejected";
  medicineId: string | null;
  medName: string;
  diffs: FieldDiff[];
  /** Present when the course total can change (dose / frequency / duration / form, or a medicine added/removed). */
  quantity: QuantityDiff | null;
  /** True when applying needs an explicit doctor confirmation first (removing a medicine). */
  requiresConfirmation: boolean;
  message?: string;
}
export interface EditResult {
  draft: DraftState;
  previews: OperationPreview[];
  /** Validation of the resulting draft (derived in one place, here). */
  issues: Issue[];
  blockers: Issue[];
}

const QTY_FIELDS: EditField[] = ["dose", "frequency", "duration_days", "dosageForm"];
const rec = (m: DraftMedicine) => m as unknown as Record<string, unknown>;
const current = (d: DraftState, m: DraftMedicine | null, f: EditField): unknown =>
  f === "follow_up_days" ? d.follow_up_days : m ? rec(m)[f] ?? null : null;

/** Applies field changes to one line and recomputes everything derived from them. */
function updateMedicine(m: DraftMedicine, changes: FieldChange[]): DraftMedicine {
  const fields = new Set(changes.map((c) => c.field));
  const next: DraftMedicine = { ...m, clarify: m.clarify.filter((c) => !fields.has(c.field as EditField)), notes: [...m.notes] };
  for (const c of changes) if (c.field !== "follow_up_days") rec(next)[c.field] = c.value;
  if (fields.has("dosageForm")) next.dosageFormSource = "doctor_selected";
  if (fields.has("strength")) next.notes = next.notes.filter((n) => !n.startsWith("Unit not spoken"));
  let out = next;
  if (fields.has("name")) out = refreshMatch({ ...out, nameVerified: false });
  else if (fields.has("strength")) out = refreshMatch(out, { keepDecision: true });
  if (fields.has("dose") || fields.has("dosageForm")) out = applyForm(out, viewMatch(out).effective);
  return out;
}

function validateOp(d: DraftState, op: EditOperation): string | null {
  if (op.operation === "ADD_MEDICINE") return null;
  if (op.targetMedicineId && !d.medicines.some((m) => m.id === op.targetMedicineId)) return "The medicine this edit targets is no longer in the draft.";
  return null;
}

/**
 * Pure: returns a new draft (the input is never mutated). Operations apply in order, each to the draft the previous left.
 * Operations that require clarification, or target an unknown id, change nothing and are reported in `previews`.
 * Untouched medicines and fields keep their exact values.
 */
export function applyEditOperations(draft: DraftState, ops: EditOperationInput[], opts: { newId?: () => string; preview?: boolean } = {}): EditResult {
  const newId = opts.newId ?? uid;
  let d: DraftState = structuredClone(draft);
  const previews: OperationPreview[] = [];
  for (const raw of ops) {
    const op = EditOperationSchema.parse(raw);
    const med = op.targetMedicineId ? d.medicines.find((m) => m.id === op.targetMedicineId) ?? null : null;
    const base = { operation: op.operation, medicineId: op.targetMedicineId, medName: med?.name ?? (op.fieldChanges.every((c) => c.field === "follow_up_days") && op.fieldChanges.length ? "Follow-up" : "") };
    const empty = { diffs: [] as FieldDiff[], quantity: null, requiresConfirmation: false };
    const err = validateOp(d, op);
    if (err) { previews.push({ ...base, ...empty, status: "rejected", message: err }); continue; }
    if (op.requiresClarification || op.operation === "CLARIFY_FIELD") {
      previews.push({ ...base, ...empty, status: "needs_clarification", message: op.clarificationQuestion ?? "Please clarify which medicine and field to change." });
      continue;
    }

    if (op.operation === "REMOVE_MEDICINE" && !op.confirmed && !opts.preview) {
      previews.push({ ...base, ...empty, requiresConfirmation: true, status: "rejected", message: `Removing ${med?.name ?? "this medicine"} needs explicit confirmation. Nothing was removed.` });
      continue;
    }

    if (op.operation === "ADD_MEDICINE") {
      const p = op.proposedMedicine!;
      let m: DraftMedicine = {
        id: p.id ?? newId(), name: p.name, strength: p.strength, dose: p.dose, frequency: p.frequency, timing: p.timing, duration_days: p.duration_days,
        catalogId: null, nameVerified: false, spoken: op.sourceUtterance, clarify: [], notes: [], dosageForm: p.dosageForm, dosageFormSource: p.dosageForm ? "doctor_selected" : "unresolved",
      };
      m = applyForm(refreshMatch(m), null);
      if (p.dosageForm) m = { ...m, dosageForm: p.dosageForm, dosageFormSource: "doctor_selected" };
      m = applyForm(m, viewMatch(m).effective);
      d.medicines = [...d.medicines, m];
      previews.push({ ...base, medicineId: m.id, medName: m.name ?? "", status: "ok", diffs: [], requiresConfirmation: false, quantity: { before: calculateQuantity({ dose: null, frequency: null, duration_days: null }), after: calculateQuantity(m) } });
    } else if (op.operation === "REMOVE_MEDICINE") {
      d.medicines = d.medicines.filter((m) => m.id !== op.targetMedicineId);
      previews.push({ ...base, status: "ok", diffs: [], requiresConfirmation: true, quantity: { before: calculateQuantity(med!), after: calculateQuantity({ dose: null, frequency: null, duration_days: null }) } });
    } else {
      const before = med ? calculateQuantity(med) : null;
      const diffs: FieldDiff[] = op.fieldChanges.map((c, i) => ({
        field: c.field, label: LABEL[c.field], before: show(current(d, med, c.field), c.field),
        after: i > 0 && c.field === "dose" && c.value === null ? REENTER_DOSE : show(c.value, c.field),
      }));
      const medChanges = op.fieldChanges.filter((c) => c.field !== "follow_up_days");
      for (const c of op.fieldChanges) if (c.field === "follow_up_days") d.follow_up_days = c.value as number | null;
      let quantity: QuantityDiff | null = null;
      if (med && medChanges.length) {
        const updated = updateMedicine(med, medChanges);
        d.medicines = d.medicines.map((m) => (m.id === med.id ? updated : m));
        if (medChanges.some((c) => QTY_FIELDS.includes(c.field))) quantity = { before: before!, after: calculateQuantity(updated) };
      }
      previews.push({ ...base, status: "ok", diffs, quantity, requiresConfirmation: false });
    }
  }
  const issues = validateDraft({ draft: d, unplaced: [], acknowledged: [], parser: "deterministic" });
  return { draft: d, previews, issues, blockers: blockers(issues) };
}

/** Preview = apply on a copy; same code path, nothing is written. */
export const previewEditOperations = (draft: DraftState, ops: EditOperationInput[], opts?: { newId?: () => string }) => applyEditOperations(draft, ops, { ...opts, preview: true }).previews;

/** Bridge: an existing single-field correction becomes one UPDATE_MEDICINE operation (primary field first, then dependents). */
export function correctionToOperation(r: Extract<CorrectionResult, { ok: true }>, sourceUtterance = ""): EditOperation {
  const toField = (f: string) => f as EditField;
  return EditOperationSchema.parse({
    operation: "UPDATE_MEDICINE",
    targetMedicineId: r.field === "follow_up_days" ? null : r.medId,
    fieldChanges: [{ field: toField(r.field as string), value: r.value as string | number | null }, ...(r.related ?? []).map((x) => ({ field: toField(x.field as string), value: x.value as string | number | null }))],
    sourceUtterance: sourceUtterance.slice(0, 500),
  });
}

/** A failed/ambiguous correction that asks a question maps to CLARIFY_FIELD. */
export function clarificationOperation(question: string, targetMedicineId: string | null, sourceUtterance = ""): EditOperation {
  return EditOperationSchema.parse({
    operation: "CLARIFY_FIELD", targetMedicineId, fieldChanges: [], sourceUtterance: sourceUtterance.slice(0, 500), requiresClarification: true, clarificationQuestion: question,
  });
}
