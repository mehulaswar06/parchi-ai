import "server-only";
import { ReminderSendError, type OutboundReminder, type ReminderSender } from "../schedule/dispatch";
import { placeBolnaCall } from "./bolna";
import { getCallConfig } from "./config";
import { CallError } from "./twilio";

/**
 * Places the dose-reminder call through the Bolna agent (channel "voice"). The dial request carries NO medicine name or dose:
 * only language and purpose, so the agent opens with a neutral "time for your medicine" and asks taken / not taken / help;
 * its extraction must return `dose_response` (taken | not_taken | help). providerMessageId = Bolna execution id, which the
 * webhook uses to bind the answer to this one dose event (lib/calls/bolnaReminder.ts).
 */
export function createBolnaReminderSender(): ReminderSender {
  return {
    channel: "voice",
    async send(m: OutboundReminder) {
      const cfg = getCallConfig();
      if (cfg.provider !== "bolna" || !cfg.enabled) throw new ReminderSendError("Bolna calls are not enabled.", "not_configured", true);
      const digits = m.to.replace(/\D/g, "");
      const to = digits.length === 10 ? `91${digits}` : digits;
      if (!cfg.allowed.includes(to)) throw new ReminderSendError("Recipient is not on the allowed list.", "recipient_not_allowed", true);
      try {
        return { providerMessageId: await placeBolnaCall(to, { language: m.language, purpose: "dose_reminder" }) };
      } catch (e) {
        // Bolna 4xx (auth, credits, rate limit) = rejected, not placed; timeouts / network / 5xx are ambiguous.
        const ce = e instanceof CallError ? e : null;
        throw new ReminderSendError(ce?.message ?? "Bolna call failed.", ce?.code ?? "send_error", !!ce && ce.status >= 400 && ce.status < 500 && ce.status !== 408);
      }
    },
  };
}
