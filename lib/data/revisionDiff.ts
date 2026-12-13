import { calculateQuantity } from "../medicines/quantity";
import type { DraftMedicine, DraftState } from "../types";
import type { PrescriptionMedicine, PrescriptionRevision } from "./models";

/**
 * Pure change preview between the last doctor-approved revision (immutable snapshot) and the working draft that
 * reopening a confirmed prescription produced. Nothing here reads or writes storage.
 */
export interface RevisionFieldDiff { field: string; label: string; before: string; after: string }
export interface RevisionMedicineChange {
  kind: "added" | "removed" | "changed";
  medicineId: string;
  name: string;
  diffs: RevisionFieldDiff[];
  /** Course total as approved vs as drafted (only when it differs). */
  quantity: { before: string; after: string } | null;
}
export interface RevisionDiff {
  baselineRevision: number;
  medicines: RevisionMedicineChange[];
  other: RevisionFieldDiff[];
  /** True when the draft is content-identical to the approved revision. */
  unchanged: boolean;
}

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));
const totalOfDraft = (m: DraftMedicine) => { const q = calculateQuantity(m); return q.status === "calculated" ? q.totalLabel : "not calculated"; };
const totalOfApproved = (m: PrescriptionMedicine) => m.quantity.totalLabel ?? "not calculated";

const FIELDS: { field: string; label: string; approved: (m: PrescriptionMedicine) => unknown; draft: (m: DraftMedicine) => unknown }[] = [
  { field: "name", label: "Medicine name", approved: (m) => m.verifiedName ?? m.spokenName, draft: (m) => m.name },
  { field: "strength", label: "Strength", approved: (m) => m.strength, draft: (m) => m.strength },
  { field: "dosageForm", label: "Dosage form", approved: (m) => m.dosageForm, draft: (m) => m.dosageForm },
  { field: "dose", label: "Units per dose", approved: (m) => m.doseQuantity, draft: (m) => m.dose },
  { field: "frequency", label: "Frequency", approved: (m) => m.frequency, draft: (m) => m.frequency },
  { field: "timing", label: "Food timing", approved: (m) => m.foodTiming, draft: (m) => m.timing },
  { field: "duration_days", label: "Duration", approved: (m) => (m.durationDays ? `${m.durationDays} days` : null), draft: (m) => (m.duration_days ? `${m.duration_days} days` : null) },
];

/** The revision a reopened draft is being edited from: the highest-numbered approved revision, if any. */
export const baselineRevision = (revisions: PrescriptionRevision[]): PrescriptionRevision | null =>
  revisions.reduce<PrescriptionRevision | null>((best, r) => (!best || r.revision > best.revision ? r : best), null);

export function diffAgainstRevision(revision: PrescriptionRevision, draft: DraftState): RevisionDiff {
  const out: RevisionMedicineChange[] = [];
  for (const a of revision.medicines) {
    const d = draft.medicines.find((m) => m.id === a.id);
    if (!d) { out.push({ kind: "removed", medicineId: a.id, name: a.verifiedName ?? a.spokenName, diffs: [], quantity: { before: totalOfApproved(a), after: "—" } }); continue; }
    const diffs = FIELDS.filter((f) => show(f.approved(a)) !== show(f.draft(d))).map((f) => ({ field: f.field, label: f.label, before: show(f.approved(a)), after: show(f.draft(d)) }));
    if (!diffs.length) continue;
    const [qb, qa] = [totalOfApproved(a), totalOfDraft(d)];
    out.push({ kind: "changed", medicineId: a.id, name: d.name ?? a.spokenName, diffs, quantity: qb !== qa ? { before: qb, after: qa } : null });
  }
  for (const d of draft.medicines)
    if (!revision.medicines.some((a) => a.id === d.id)) out.push({ kind: "added", medicineId: d.id, name: d.name ?? "New medicine", diffs: [], quantity: { before: "—", after: totalOfDraft(d) } });

  const other: RevisionFieldDiff[] = [];
  if (show(revision.diagnosisOrComplaintText) !== show(draft.diagnosis?.trim() || null)) other.push({ field: "diagnosis", label: "Diagnosis / complaint", before: show(revision.diagnosisOrComplaintText), after: show(draft.diagnosis) });
  if (revision.advice.join("\n") !== draft.advice.join("\n")) other.push({ field: "advice", label: "Advice", before: show(revision.advice.join(" ")), after: show(draft.advice.join(" ")) });
  if ((revision.followUp.afterDays ?? null) !== (draft.follow_up_days ?? null)) other.push({ field: "follow_up_days", label: "Follow-up", before: revision.followUp.afterDays ? `${revision.followUp.afterDays} days` : "—", after: draft.follow_up_days ? `${draft.follow_up_days} days` : "—" });
  return { baselineRevision: revision.revision, medicines: out, other, unchanged: !out.length && !other.length };
}
