/**
 * Provider-neutral due-event processing (pure rules). A future authenticated job/worker calls the repository's
 * processDue(), which runs these checks inside a transaction per event and records a dispatch attempt.
 *
 * It never sends anything and never marks a reminder sent/delivered: an attempt is "prepared" until a real provider
 * (WhatsApp / voice / SMS — later steps) reports back. It never marks a dose TAKEN.
 */
import type { PrescriptionRevision } from "../data/models";
import type { Patient, Prescription } from "../types";
import type { MedicationSchedule, ScheduledDoseEvent } from "./engine";

export type DispatchChannel = "unassigned" | "whatsapp" | "voice" | "sms";

/** Minimal reminder payload: references only — no medicine text, dose advice or clinical content. */
export interface ReminderPayload {
  doseEventId: string;
  patientId: string;
  prescriptionId: string;
  prescriptionRevision: number;
  medicineId: string;
  scheduledAt: string;
  preferredLanguage: "hi" | "mr";
  approvedInstructionReference: string;
  communicationChannel: DispatchChannel;
}

export interface DispatchAttempt {
  id: string; // `att_${doseEventId}` — one attempt record per event => no duplicate dispatch
  doseEventId: string;
  patientId: string;
  prescriptionId: string;
  prescriptionRevision: number;
  channel: DispatchChannel;
  /** "prepared" = handed to the dispatch queue; delivery status comes ONLY from a provider callback (later step). */
  status: "prepared";
  providerConfirmed: false;
  payload: ReminderPayload;
  preparedAt: string;
  synthetic: true;
}

export type IneligibleReason =
  | "event_not_scheduled" | "outside_dispatch_window" | "schedule_not_active" | "schedule_not_accepted"
  | "revision_not_current" | "prescription_not_confirmed" | "no_communication_consent" | "already_prepared" | "missing_records";

export const attemptId = (doseEventId: string) => `att_${doseEventId}`;

export function checkEligibility(
  args: { event: ScheduledDoseEvent | null; schedule: MedicationSchedule | null; rx: Prescription | null; revisions: PrescriptionRevision[]; patient: Patient | null; existingAttempt: DispatchAttempt | null },
  now: string, graceMinutes: number,
): { ok: true } | { ok: false; reason: IneligibleReason } {
  const { event, schedule, rx, revisions, patient, existingAttempt } = args;
  if (!event || !schedule || !rx || !patient) return { ok: false, reason: "missing_records" };
  if (existingAttempt) return { ok: false, reason: "already_prepared" };
  if (event.status !== "scheduled") return { ok: false, reason: "event_not_scheduled" };
  const t = Date.parse(event.scheduledAt), n = Date.parse(now);
  if (t > n || t < n - graceMinutes * 60_000) return { ok: false, reason: "outside_dispatch_window" };
  if (schedule.status !== "active") return { ok: false, reason: "schedule_not_active" };
  if (!schedule.acceptedAt) return { ok: false, reason: "schedule_not_accepted" };
  if (rx.status !== "confirmed" || !rx.confirmation || rx.discardedAt) return { ok: false, reason: "prescription_not_confirmed" };
  const current = revisions.find((r) => r.status === "confirmed");
  if (!current || current.revision !== event.prescriptionRevision || rx.confirmation.revision !== event.prescriptionRevision || schedule.prescriptionRevision !== event.prescriptionRevision)
    return { ok: false, reason: "revision_not_current" };
  if (!patient.communicationConsent) return { ok: false, reason: "no_communication_consent" };
  return { ok: true };
}

export function buildAttempt(event: ScheduledDoseEvent, patient: Patient, channel: DispatchChannel, now: string): DispatchAttempt {
  const payload: ReminderPayload = {
    doseEventId: event.id, patientId: event.patientId, prescriptionId: event.prescriptionId, prescriptionRevision: event.prescriptionRevision,
    medicineId: event.medicineId, scheduledAt: event.scheduledAt, preferredLanguage: patient.language,
    approvedInstructionReference: event.instructionRef, communicationChannel: channel,
  };
  return { id: attemptId(event.id), doseEventId: event.id, patientId: event.patientId, prescriptionId: event.prescriptionId, prescriptionRevision: event.prescriptionRevision, channel, status: "prepared", providerConfirmed: false, payload, preparedAt: now, synthetic: true };
}
