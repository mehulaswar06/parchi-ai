import "server-only";
import { getWhatsAppConfig } from "./config";
import { WhatsAppError, sendTemplateMessage } from "./graph";
import { makeReminderRef } from "./security";
import { ReminderSendError, type OutboundReminder, type ReminderSender } from "../schedule/dispatch";

/**
 * Daily medicine reminder over the Meta WhatsApp Cloud API (utility template with three quick-reply buttons whose
 * payloads are signed, dose-event-bound references the webhook validates). Template text is approved in Meta's
 * dashboard (default name "parchi_reminder", body params: patient, medicine, local time). The doctor-approved
 * schedule/revision supplies the content; nothing is generated. Sends are refused to numbers outside
 * WHATSAPP_ALLOWED_NUMBERS. Twilio is not supported for reminders (its replies do not reach the signed-reference webhook).
 */
export function createWhatsAppReminderSender(): ReminderSender {
  return {
    channel: "whatsapp",
    async send(m: OutboundReminder) {
      const cfg = getWhatsAppConfig();
      const secret = process.env.PARCHI_REMINDER_REF_SECRET?.trim() ?? "";
      if (!cfg.flag || cfg.provider !== "meta" || !cfg.token || !cfg.phoneId) throw new ReminderSendError("WhatsApp (Meta) sending is not enabled.", "not_configured", true);
      if (secret.length < 32) throw new ReminderSendError("Reminder reference secret is not configured.", "not_configured", true);
      const to = m.to.replace(/\D/g, "");
      const wa = to.length === 10 ? `91${to}` : to;
      if (!cfg.allowed.includes(wa)) throw new ReminderSendError("Recipient is not on the allowed list.", "recipient_not_allowed", true);
      const units = `${m.unitsPerAdministration}${m.unitType ? ` ${m.unitType}` : ""}`;
      try {
        const id = await sendTemplateMessage({
          to: wa,
          name: process.env.WHATSAPP_REMINDER_TEMPLATE_NAME?.trim() || "parchi_reminder",
          lang: m.language,
          body: [m.patientName.split(/\s+/)[0] ?? m.patientName, `${m.medicineName} (${units})`, m.localTime],
          buttonPayloads: (["TAKEN", "NOT_YET", "NEED_HELP"] as const).map((i) => makeReminderRef(m.doseEventId, i, secret)),
        });
        return { providerMessageId: id };
      } catch (e) {
        // A 4xx from Graph means the request was rejected (not sent); network errors/timeouts/5xx are ambiguous.
        const we = e instanceof WhatsAppError ? e : null;
        throw new ReminderSendError(we?.message ?? "WhatsApp send failed.", we?.code ?? "send_error", !!we?.rejected);
      }
    },
  };
}
