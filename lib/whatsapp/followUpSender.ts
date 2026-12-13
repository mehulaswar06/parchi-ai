import "server-only";
import { getWhatsAppConfig } from "./config";
import { WhatsAppError, sendTemplateMessage } from "./graph";
import { ReminderSendError } from "../schedule/dispatch";
import { WA_BUTTONS, makeFollowUpRef, questionOf, type FollowUpSender } from "../schedule/followUp";

/**
 * End-of-course follow-up over the Meta WhatsApp Cloud API: one utility template per question (a cold message can only be a
 * template), each with quick-reply buttons whose payloads are signed, follow-up-bound references (lib/schedule/followUp.ts).
 * Template names: `${WHATSAPP_FOLLOWUP_TEMPLATE_PREFIX:-parchi_followup}_condition | _doctor | _meds`, body param {{1}} = patient first name.
 * Button order must match WA_BUTTONS (condition: better, same, worse; doctor: yes, no; meds: yes, partly, no). Text is approved in Meta's
 * dashboard; Parchi supplies no clinical content. Sends are refused to numbers outside WHATSAPP_ALLOWED_NUMBERS.
 */
export function createWhatsAppFollowUpSender(): FollowUpSender {
  return {
    channel: "whatsapp",
    async send(m) {
      const cfg = getWhatsAppConfig();
      const secret = process.env.PARCHI_REMINDER_REF_SECRET?.trim() ?? "";
      const q = questionOf(m.attemptKey);
      if (!q) throw new ReminderSendError("Not a WhatsApp follow-up attempt.", "bad_attempt", true);
      if (!cfg.flag || cfg.provider !== "meta" || !cfg.token || !cfg.phoneId) throw new ReminderSendError("WhatsApp (Meta) sending is not enabled.", "not_configured", true);
      if (secret.length < 32) throw new ReminderSendError("Reminder reference secret is not configured.", "not_configured", true);
      const digits = m.to.replace(/\D/g, "");
      const wa = digits.length === 10 ? `91${digits}` : digits;
      if (!cfg.allowed.includes(wa)) throw new ReminderSendError("Recipient is not on the allowed list.", "recipient_not_allowed", true);
      const prefix = process.env.WHATSAPP_FOLLOWUP_TEMPLATE_PREFIX?.trim() || "parchi_followup";
      try {
        const id = await sendTemplateMessage({
          to: wa, name: `${prefix}_${q}`, lang: m.language,
          body: [m.patientName.split(/\s+/)[0] ?? m.patientName],
          buttonPayloads: WA_BUTTONS[q].map((a) => makeFollowUpRef(m.followUpId, q, a, secret)),
        });
        return { providerMessageId: id };
      } catch (e) {
        const we = e instanceof WhatsAppError ? e : null;
        throw new ReminderSendError(we?.message ?? "WhatsApp send failed.", we?.code ?? "send_error", !!we?.rejected);
      }
    },
  };
}
