import "server-only";
import type { ParchiRepositories } from "../data/repository";
import type { ReminderPayload } from "../schedule/dispatch";
import { getWhatsAppConfig } from "./config";
import { normalizePhone } from "./format";
import { WhatsAppError, sendReplyButtons } from "./graph";
import { buildReminderMessage } from "./reminderMessage";

export type ReminderSkipReason = "not_enabled" | "not_configured" | "missing_patient" | "no_consent" | "not_allowed" | "window_closed" | "provider_error";
export interface ReminderSendSummary { sent: number; skipped: Partial<Record<ReminderSkipReason, number>> }

/**
 * Sends prepared WhatsApp reminders (Meta Cloud API) as plain session messages with Taken / Not yet / Need help buttons.
 * A reminder is skipped, never retried as a template, when the patient's 24-hour window is closed (Meta 131047).
 * Consent and the allow-list are rechecked here at send time. Logs carry counts only, never phones or text.
 */
export async function sendWhatsAppReminders(repos: ParchiRepositories, payloads: ReminderPayload[], refSecret: string | null): Promise<ReminderSendSummary> {
  const summary: ReminderSendSummary = { sent: 0, skipped: {} };
  const skip = (r: ReminderSkipReason) => { summary.skipped[r] = (summary.skipped[r] ?? 0) + 1; };
  const due = payloads.filter((p) => p.communicationChannel === "whatsapp");
  if (!due.length) return summary;
  const cfg = getWhatsAppConfig();
  if (!cfg.enabled || cfg.provider !== "meta") { due.forEach(() => skip("not_enabled")); return summary; }
  if (!refSecret) { due.forEach(() => skip("not_configured")); return summary; }

  for (const p of due) {
    const patient = await repos.patients.get(p.patientId);
    if (!patient) { skip("missing_patient"); continue; }
    if (!patient.communicationConsent) { skip("no_consent"); continue; }
    const to = normalizePhone(patient.phone);
    if (!cfg.allowed.includes(to)) { skip("not_allowed"); continue; }
    const msg = buildReminderMessage({ doseEventId: p.doseEventId, scheduledAt: p.scheduledAt, language: p.preferredLanguage, refSecret });
    try {
      await sendReplyButtons(to, msg.body, msg.buttons);
      summary.sent++;
    } catch (e) {
      if (e instanceof WhatsAppError && e.code === "131047") skip("window_closed");
      else { skip("provider_error"); console.warn(`[parchi:whatsapp] reminder send failed code=${e instanceof WhatsAppError ? e.code : (e as Error).name}`); }
    }
  }
  return summary;
}
