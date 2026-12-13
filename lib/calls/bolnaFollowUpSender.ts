import "server-only";
import { ReminderSendError } from "../schedule/dispatch";
import type { FollowUpSender } from "../schedule/followUp";
import { placeBolnaCall } from "./bolna";
import { getCallConfig } from "./config";
import { CallError } from "./twilio";

/**
 * Places the end-of-course follow-up call through the Bolna agent. The dial request carries NO health data: language and
 * purpose "course_followup" only (Bolna's /call takes per-call data solely as user_data variables; there is no per-call prompt override).
 * The agent must ask the three fixed questions and return extracted_data keys condition (better|same|worse), needs_doctor (yes|no)
 * and took_regularly (yes|partly|no); see lib/schedule/followUp.ts VOICE_KEYS. providerMessageId = Bolna execution id.
 */
export function createBolnaFollowUpSender(): FollowUpSender {
  return {
    channel: "voice",
    async send(m) {
      const cfg = getCallConfig();
      if (cfg.provider !== "bolna" || !cfg.enabled) throw new ReminderSendError("Bolna calls are not enabled.", "not_configured", true);
      const digits = m.to.replace(/\D/g, "");
      const to = digits.length === 10 ? `91${digits}` : digits;
      if (!cfg.allowed.includes(to)) throw new ReminderSendError("Recipient is not on the allowed list.", "recipient_not_allowed", true);
      try {
        return { providerMessageId: await placeBolnaCall(to, { language: m.language, purpose: "course_followup" }) };
      } catch (e) {
        const ce = e instanceof CallError ? e : null;
        throw new ReminderSendError(ce?.message ?? "Bolna call failed.", ce?.code ?? "send_error", !!ce && ce.status >= 400 && ce.status < 500 && ce.status !== 408);
      }
    },
  };
}
