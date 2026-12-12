/**
 * Schedule lifecycle planners (pure). Used identically by the browser-local store, the in-memory repository
 * and the Firestore repository. Each returns exactly the records to write.
 */
import type { PrescriptionRevision } from "../data/models";
import type { Prescription } from "../types";
import { applyAcceptance, proposeSchedule, reconcileEvents, type AcceptInput, type MedicationSchedule, type ScheduledDoseEvent } from "./engine";

export type ScheduleRejection = { ok: false; status: 404 | 409 | 422; code: string; message: string };
export type SchedulePlan = { ok: true; schedules: MedicationSchedule[]; events: ScheduledDoseEvent[] };

const activeRevisionOf = (rx: Prescription, revisions: PrescriptionRevision[]) =>
  rx.status === "confirmed" && rx.confirmation?.revision ? revisions.find((r) => r.revision === rx.confirmation!.revision && r.status === "confirmed") ?? null : null;

/** Pending schedules for every medicine of the CURRENT approved revision (idempotent: existing ones are kept). */
export function planPropose(rx: Prescription | null, revisions: PrescriptionRevision[], existing: MedicationSchedule[], now: string): SchedulePlan | ScheduleRejection {
  if (!rx || rx.discardedAt) return { ok: false, status: 404, code: "not_found", message: "Prescription not found." };
  const rev = activeRevisionOf(rx, revisions);
  if (!rev) return { ok: false, status: 409, code: "not_confirmed", message: "Reminders can only be scheduled from a doctor-confirmed prescription." };
  const have = new Set(existing.map((s) => s.id));
  return { ok: true, schedules: rev.medicines.map((m) => proposeSchedule(rev, m, now)).filter((s) => !have.has(s.id)), events: [] };
}

/** Accept (or re-time) a schedule and reconcile its dose events. Only for the prescription's current approved revision. */
export function planAccept(
  schedule: MedicationSchedule | null, rx: Prescription | null, revisions: PrescriptionRevision[], events: ScheduledDoseEvent[], input: AcceptInput, now: string,
): SchedulePlan | ScheduleRejection {
  if (!schedule || !rx || rx.discardedAt) return { ok: false, status: 404, code: "not_found", message: "Schedule not found." };
  const rev = activeRevisionOf(rx, revisions);
  if (!rev || rev.revision !== schedule.prescriptionRevision)
    return { ok: false, status: 409, code: "revision_not_active", message: "This schedule belongs to a prescription revision that is no longer approved. Reconfirm the prescription to schedule reminders." };
  const a = applyAcceptance(schedule, input, now);
  if (!a.ok) return { ok: false, status: 422, code: a.code, message: a.message };
  const writes = reconcileEvents(a.schedule, events, now);
  const changed = a.schedule.version !== schedule.version || a.schedule.status !== schedule.status;
  return { ok: true, schedules: changed ? [a.schedule] : [], events: writes };
}

/** Doctor skips reminders for a medicine: the schedule is cancelled and future events are cancelled. */
export function planSkip(schedule: MedicationSchedule | null, events: ScheduledDoseEvent[], now: string): SchedulePlan | ScheduleRejection {
  if (!schedule) return { ok: false, status: 404, code: "not_found", message: "Schedule not found." };
  if (schedule.status === "superseded" || schedule.status === "completed") return { ok: false, status: 409, code: "not_active", message: `This schedule is ${schedule.status}.` };
  if (schedule.status === "cancelled") return { ok: true, schedules: [], events: [] };
  const next: MedicationSchedule = { ...schedule, status: "cancelled", cancelledReason: "skipped_by_doctor", updatedAt: now };
  return { ok: true, schedules: [next], events: reconcileEvents(next, events, now, { cancelAllFuture: "skipped_by_doctor" }) };
}
