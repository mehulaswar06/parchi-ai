/**
 * Provider-neutral due-event processing (pure rules). The authenticated worker calls the repository's processDue()
 * (prepare: one attempt record per due event) and then sendPrepared() (claim -> send -> record result).
 *
 * Lifecycle of an attempt: prepared -> sending (CLAIMED in a committed transaction BEFORE the provider is called)
 * -> sent | failed; provider callbacks then advance sent -> delivered -> read (or -> failed). "sending" is never
 * retried automatically: a crash after the claim could mean the message went out, and a duplicate medicine reminder
 * is worse than a missed one. Delivery status never touches adherence: nothing here marks a dose TAKEN.
 */
import type { PrescriptionRevision } from "../data/models";
import type { Language } from "../languages";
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
  preferredLanguage: Language;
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
  status: AttemptStatus;
  /** True once the provider has accepted the message (a provider message id exists). Not "delivered". */
  providerConfirmed: boolean;
  payload: ReminderPayload;
  preparedAt: string;
  synthetic: true;
  // --- send / delivery tracking (absent on attempts prepared before WhatsApp sending existed)
  claimedAt?: string | null;
  sendCount?: number; // times a send was claimed (a definite not-sent failure may be retried, bounded)
  providerMessageId?: string | null;
  sentAt?: string | null;
  deliveredAt?: string | null;
  readAt?: string | null;
  failedAt?: string | null;
  errorCodes?: string[];
  /** true when a send failed after the request may have reached the provider (do not auto-resend). */
  outcomeUnknown?: boolean;
  skippedReason?: IneligibleReason | null;
  statusUpdatedAt?: string | null;
}

export type AttemptStatus = "prepared" | "sending" | "sent" | "delivered" | "read" | "failed" | "skipped";
export const MAX_SEND_CLAIMS = 3;

/** A message to hand to a provider. Contains only what the approved revision says; no dose advice is generated. */
export interface OutboundReminder {
  attemptId: string;
  doseEventId: string;
  to: string; // patient's registered phone, as stored
  language: Language;
  patientName: string;
  medicineName: string;
  localTime: string; // HH:MM in the schedule's time zone
  unitsPerAdministration: string;
  unitType: string | null;
}
/** Sender port. Implementations throw ReminderSendError; the worker never leaks tokens or phone numbers into it. */
export interface ReminderSender {
  readonly channel: DispatchChannel;
  send(m: OutboundReminder): Promise<{ providerMessageId: string }>;
}
export class ReminderSendError extends Error {
  /** true = the request provably never reached the provider (config/validation), so one bounded retry is safe. */
  constructor(message: string, public code: string, public definitelyNotSent = false) { super(message); }
}

const RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3 };
/** Fold a provider callback into an attempt. Monotonic (out-of-order/duplicate callbacks are harmless); failure never overrides delivered/read. */
export function applyProviderStatus(a: DispatchAttempt, status: "sent" | "delivered" | "read" | "failed", at: string, errorCodes: number[] = []): DispatchAttempt {
  if (a.status === "skipped" || a.status === "prepared") return a; // not something we sent
  const next = { ...a, statusUpdatedAt: at };
  if (status === "failed") {
    if (a.status === "delivered" || a.status === "read") return a;
    return { ...next, status: "failed", failedAt: a.failedAt ?? at, errorCodes: [...new Set([...(a.errorCodes ?? []), ...errorCodes.map(String)])].slice(0, 10) };
  }
  if (a.status === "failed" && !a.providerMessageId) return a;
  const cur = RANK[a.status] ?? 0; // sending/failed rank 0: a late "sent/delivered" callback recovers them
  if (RANK[status] <= cur) return a;
  return { ...next, status, providerConfirmed: true, failedAt: null, sentAt: a.sentAt ?? at, ...(status !== "sent" && { deliveredAt: a.deliveredAt ?? at }), ...(status === "read" && { readAt: at }) };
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
  return { id: attemptId(event.id), doseEventId: event.id, patientId: event.patientId, prescriptionId: event.prescriptionId, prescriptionRevision: event.prescriptionRevision, channel, status: "prepared", providerConfirmed: false, payload, preparedAt: now, synthetic: true, sendCount: 0 };
}
