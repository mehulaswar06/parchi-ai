/**
 * Bolna dose-reminder calls (parchi-ai-ujy): pure parsing + durable, idempotent recording against the dose-event store
 * (lib/data). No server-only so scripts/bolna-reminder-check.ts can drive it with the in-memory backend.
 *
 * Rules:
 *  - A reminder call is a dispatch attempt (channel "voice") whose providerMessageId is the Bolna execution id. The execution id
 *    is the ONLY binding from a webhook to a dose event; nothing the patient or agent says can name a different dose.
 *  - An answered call, a completed call, a long transcript or a voicemail NEVER marks a dose taken. Only an explicit
 *    extracted answer `dose_response` that is exactly taken | not_taken | help becomes a PatientResponse (channel "ivr").
 *    Anything else (missing, free text, "yes", unclear) is recorded as nothing and the dose stays open.
 *  - Responses require patient consent and a still-current, approved dose event (superseded => rejected). Redelivery is a no-op.
 */
import type { ParchiRepositories } from "../data/repository";
import type { PatientResponse, PatientResponseValue } from "../data/models";
import { currentAndActive, readDoseContext } from "../whatsapp/process";
import type { BolnaCallEnd } from "./bolnaPayload";
import { isTerminalStatus } from "./status";

export const DOSE_ANSWER_KEY = "dose_response";
const ANSWERS: Record<string, PatientResponseValue> = { taken: "taken", not_taken: "not_taken", help: "need_help", need_help: "need_help" };

/** Strict: only the exact enum (case/space/hyphen-insensitive). Never guesses from prose. */
export function parseDoseAnswer(answers: Record<string, string>): PatientResponseValue | null {
  const raw = answers[DOSE_ANSWER_KEY];
  if (typeof raw !== "string") return null;
  return ANSWERS[raw.trim().toLowerCase().replace(/[\s-]+/g, "_")] ?? null;
}

export type ReminderEndResult = "unknown_attempt" | "status_only" | "no_answer" | "recorded" | "duplicate" | "rejected_consent" | "rejected_superseded";

export const reminderResponseId = (executionId: string) => `pr_bolna_${executionId}`;

export async function processBolnaReminderEnd(repos: ParchiRepositories, p: BolnaCallEnd, now = new Date().toISOString()): Promise<ReminderEndResult> {
  const attempt = (await repos.backend.listDispatchAttempts()).find((a) => a.channel === "voice" && a.providerMessageId === p.executionId);
  if (!attempt) return "unknown_attempt";
  const terminal = isTerminalStatus(p.status);
  // Delivery bookkeeping only (monotonic; never adherence). "delivered" = the patient's phone was answered by a person.
  if (p.status === "in-progress" || (p.status === "completed" && !p.voicemail)) await repos.dispatch.recordProviderStatus(p.executionId, "delivered", now);
  else if (terminal) await repos.dispatch.recordProviderStatus(p.executionId, "failed", now);
  if (!terminal || p.status !== "completed" || p.voicemail) return "status_only";

  const response = parseDoseAnswer(p.answers);
  if (!response) return "no_answer"; // answered/completed alone changes nothing

  const id = reminderResponseId(p.executionId);
  if ((await repos.backend.listResponses(attempt.patientId)).some((r) => r.id === id)) return "duplicate"; // redelivery
  return repos.backend.transaction(async (tx) => {
    const ctx = await readDoseContext(tx, attempt.doseEventId);
    if (!ctx.event || !ctx.patient || ctx.event.patientId !== attempt.patientId) return "rejected_superseded" as const;
    if (!ctx.patient.communicationConsent) return "rejected_consent" as const;
    if (!currentAndActive(ctx.event, ctx.schedule, ctx.rx, ctx.revisions)) return "rejected_superseded" as const;
    const r: PatientResponse = { id, doseEventId: ctx.event.id, patientId: ctx.event.patientId, prescriptionId: ctx.event.prescriptionId, response, responseChannel: "ivr", respondedAt: now, providerMessageId: p.executionId, synthetic: true };
    tx.putResponse(r);
    if (response === "need_help" && !ctx.openAlerts.length)
      tx.putAlert({ id: `al_${id}`, patientId: ctx.event.patientId, prescriptionId: ctx.event.prescriptionId, reason: "need_help", status: "open", createdAt: now, resolvedAt: null, synthetic: true });
    return "recorded" as const;
  });
}
