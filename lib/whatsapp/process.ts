/**
 * Durable, idempotent processing of verified WhatsApp notifications.
 *
 * One transaction per notification, keyed by the provider message id (and status) — a Meta retry finds the
 * existing ChannelEvent and changes nothing. Associations are made only when they are authorised:
 *  - interactive buttons: the signed reference must name a dose event of the CURRENT approved revision, whose
 *    patient has communication consent and whose registered phone matches the sender;
 *  - free text: only when the sender matches exactly one consented patient AND exactly one valid reminder was
 *    prepared for them recently. Otherwise the reply is stored as unmatched / needs clarification.
 * UNKNOWN intent is never recorded as taken or missed. Delivery statuses never change adherence.
 */
import type { ParchiRepositories, Tx } from "../data/repository";
import type { ChannelEvent, FollowUpAlert, PatientResponse, PrescriptionRevision } from "../data/models";
import type { Patient, Prescription } from "../types";
import type { MedicationSchedule, ScheduledDoseEvent } from "../schedule/engine";
import { classifyReply, INTENT_TO_RESPONSE, type ReplyIntent } from "../responses/intent";
import { phoneHash, readReminderRef } from "./security";
import type { InboundMessage, StatusUpdate } from "./envelope";
import { applyFollowUpButton } from "./followUp";
import { isFollowUpRef } from "../schedule/followUp";

export interface ProcessContext { secret: string; now: string; contextWindowHours?: number }
export type ProcessOutcome = { id: string; duplicate: boolean; processingStatus: ChannelEvent["processingStatus"]; /** set when an end-of-course follow-up answer needs a doctor (caller raises the assistance request) */ followUpNeedsDoctor?: string };

const tsToIso = (ts: string | null) => (ts && /^\d{9,11}$/.test(ts) ? new Date(Number(ts) * 1000).toISOString() : null);

/** Is this dose event still the live, approved instruction it was sent for? */
export function currentAndActive(event: ScheduledDoseEvent | null, schedule: MedicationSchedule | null, rx: Prescription | null, revisions: PrescriptionRevision[]) {
  if (!event || !schedule || !rx) return false;
  const current = revisions.find((r) => r.status === "confirmed");
  return event.status === "scheduled" && (schedule.status === "active" || schedule.status === "completed")
    && rx.status === "confirmed" && !rx.discardedAt && !!current && current.revision === event.prescriptionRevision && rx.confirmation?.revision === event.prescriptionRevision;
}

export async function readDoseContext(tx: Tx, doseEventId: string) {
  const event = await tx.getDoseEvent(doseEventId);
  if (!event) return { event: null, schedule: null, rx: null, revisions: [] as PrescriptionRevision[], patient: null as Patient | null, openAlerts: [] as FollowUpAlert[] };
  const [schedule, rx, revisions, patient, openAlerts] = await Promise.all([tx.getSchedule(event.scheduleId), tx.getPrescription(event.prescriptionId), tx.getRevisions(event.prescriptionId), tx.getPatient(event.patientId), tx.getOpenAlerts(event.prescriptionId)]);
  return { event, schedule, rx, revisions, patient, openAlerts };
}

export async function processInboundMessage(repos: ParchiRepositories, msg: InboundMessage, ctx: ProcessContext): Promise<ProcessOutcome> {
  const id = `wa_msg_${msg.id}`;
  const senderHash = phoneHash(msg.from, ctx.secret);
  // Candidate patients and recent reminder context are looked up first (reads), then re-validated inside the transaction.
  const patients = msg.kind === "text" ? (await repos.backend.listPatients()).filter((p) => !!senderHash && phoneHash(p.phone, ctx.secret) === senderHash) : [];
  const windowMs = (ctx.contextWindowHours ?? 12) * 3600_000;
  const recentAttempts = msg.kind === "text" && patients.length === 1
    ? (await repos.backend.listDispatchAttempts()).filter((a) => a.patientId === patients[0].id && Date.parse(ctx.now) - Date.parse(a.preparedAt) <= windowMs && Date.parse(a.preparedAt) <= Date.parse(ctx.now))
    : [];

  return repos.backend.transaction(async (tx) => {
    const existing = await tx.getChannelEvent(id);
    if (existing) return { id, duplicate: true, processingStatus: existing.processingStatus };

    const base: ChannelEvent = {
      id, provider: "whatsapp", providerMessageId: msg.id, eventType: "inbound_message", messageType: msg.kind === "unsupported" ? msg.messageType : msg.kind,
      providerStatus: null, senderHash, patientId: null, doseEventId: null, prescriptionId: null, prescriptionRevision: null, intent: null,
      processingStatus: "unmatched", responseId: null, alertId: null, errorCodes: [], providerTimestamp: tsToIso(msg.timestamp), receivedAt: ctx.now, synthetic: true,
    };
    const finish = (rec: ChannelEvent) => { tx.putChannelEvent(rec); return { id, duplicate: false, processingStatus: rec.processingStatus }; };

    if (msg.kind === "unsupported") return finish({ ...base, processingStatus: "unsupported_message_type" });

    let intent: ReplyIntent;
    let dctx: Awaited<ReturnType<typeof readDoseContext>> | null = null;

    if (msg.kind === "button" && isFollowUpRef(msg.payload)) {
      const r = await applyFollowUpButton(tx, msg.payload, base, senderHash, ctx);
      const out = finish(r.event);
      return r.followUp?.status === "needs_doctor" ? { ...out, followUpNeedsDoctor: r.followUp.id } : out;
    }

    if (msg.kind === "button") {
      const ref = readReminderRef(msg.payload, ctx.secret);
      if (!ref) return finish({ ...base, processingStatus: "rejected_invalid_reference" });
      intent = ref.intent;
      dctx = await readDoseContext(tx, ref.doseEventId);
      if (!dctx.event || !dctx.patient) return finish({ ...base, intent, processingStatus: "rejected_invalid_reference" });
      const link = { intent, patientId: dctx.patient.id, doseEventId: dctx.event.id, prescriptionId: dctx.event.prescriptionId, prescriptionRevision: dctx.event.prescriptionRevision };
      if (!senderHash || phoneHash(dctx.patient.phone, ctx.secret) !== senderHash) return finish({ ...base, intent, processingStatus: "rejected_wrong_patient" });
      if (!dctx.patient.communicationConsent) return finish({ ...base, ...link, processingStatus: "rejected_no_consent" });
      if (!currentAndActive(dctx.event, dctx.schedule, dctx.rx, dctx.revisions)) return finish({ ...base, ...link, processingStatus: "rejected_superseded" });
    } else {
      intent = classifyReply(msg.text);
      if (patients.length !== 1) return finish({ ...base, intent, processingStatus: "unmatched" });
      const patient = await tx.getPatient(patients[0].id);
      if (!patient || phoneHash(patient.phone, ctx.secret) !== senderHash) return finish({ ...base, intent, processingStatus: "unmatched" });
      if (!patient.communicationConsent) return finish({ ...base, intent, patientId: patient.id, processingStatus: "rejected_no_consent" });
      // Exactly one valid, current reminder context — otherwise do not guess.
      const valid: Awaited<ReturnType<typeof readDoseContext>>[] = [];
      for (const a of recentAttempts) {
        const c = await readDoseContext(tx, a.doseEventId);
        if (c.patient?.id === patient.id && currentAndActive(c.event, c.schedule, c.rx, c.revisions)) valid.push(c);
      }
      if (valid.length !== 1) return finish({ ...base, intent, patientId: patient.id, processingStatus: valid.length ? "needs_clarification" : "unmatched" });
      dctx = valid[0];
      if (intent === "UNKNOWN") return finish({ ...base, intent, patientId: patient.id, doseEventId: dctx.event!.id, prescriptionId: dctx.event!.prescriptionId, prescriptionRevision: dctx.event!.prescriptionRevision, processingStatus: "needs_clarification" });
    }

    // Authorised and unambiguous: record the canonical PatientResponse (+ one open alert for "need help").
    const ev = dctx!.event!;
    const known = intent as Exclude<ReplyIntent, "UNKNOWN">;
    const response: PatientResponse = {
      id: `pr_${id}`, doseEventId: ev.id, patientId: ev.patientId, prescriptionId: ev.prescriptionId,
      response: INTENT_TO_RESPONSE[known], responseChannel: "whatsapp", respondedAt: tsToIso(msg.timestamp) ?? ctx.now,
      providerMessageId: msg.id, intent: known, synthetic: true,
    };
    tx.putResponse(response);
    let alertId: string | null = null;
    if (known === "NEED_HELP") {
      if (dctx!.openAlerts.length) alertId = dctx!.openAlerts[0].id;
      else {
        alertId = `al_${id}`;
        tx.putAlert({ id: alertId, patientId: ev.patientId, prescriptionId: ev.prescriptionId, reason: "need_help", status: "open", createdAt: ctx.now, resolvedAt: null, synthetic: true });
      }
    }
    return finish({ ...base, intent: known, patientId: ev.patientId, doseEventId: ev.id, prescriptionId: ev.prescriptionId, prescriptionRevision: ev.prescriptionRevision, processingStatus: "response_recorded", responseId: response.id, alertId });
  });
}

/** Each status transition (sent / delivered / read / failed) is its own idempotent record. Never touches adherence. */
export async function processStatus(repos: ParchiRepositories, st: StatusUpdate, ctx: ProcessContext): Promise<ProcessOutcome> {
  const id = `wa_st_${st.id}_${st.rawStatus.replace(/[^a-z_]/gi, "").slice(0, 20) || "unknown"}`;
  // Which reminder attempt (if any) did we send under this provider message id? Read first, re-validated in the transaction.
  const attempt = (await repos.backend.listDispatchAttempts()).find((a) => a.providerMessageId === st.id) ?? null;
  const outcome = await repos.backend.transaction(async (tx) => {
    const existing = await tx.getChannelEvent(id);
    if (existing) return { id, duplicate: true, processingStatus: existing.processingStatus };
    tx.putChannelEvent({
      id, provider: "whatsapp", providerMessageId: st.id, eventType: "message_status", messageType: null, providerStatus: st.status === "other" ? st.rawStatus.slice(0, 20) : st.status,
      senderHash: phoneHash(st.recipient, ctx.secret), patientId: attempt?.patientId ?? null, doseEventId: attempt?.doseEventId ?? null, prescriptionId: attempt?.prescriptionId ?? null, prescriptionRevision: attempt?.prescriptionRevision ?? null, intent: null,
      processingStatus: "status_recorded", responseId: null, alertId: null, errorCodes: st.errorCodes.slice(0, 10), providerTimestamp: tsToIso(st.timestamp), receivedAt: ctx.now, synthetic: true,
    });
    return { id, duplicate: false, processingStatus: "status_recorded" as const };
  });
  // Fold the transition into the reminder attempt (monotonic + idempotent, so it also runs on a duplicate callback to heal a crash between the two writes). Not adherence.
  if (attempt && st.status !== "other")
    await repos.dispatch.recordProviderStatus(st.id, st.status, tsToIso(st.timestamp) ?? ctx.now, st.errorCodes);
  return outcome;
}
