import { NextResponse } from "next/server";
import { z } from "zod";
import { isOpenDose, revisionIdOfDose } from "@/lib/calls/reminder";
import { isDbConfigured } from "@/lib/db/client";
import { getDoseContext } from "@/lib/db/reminders";
import { recordWaEvent } from "@/lib/db/whatsapp";
import { guard } from "@/lib/rateLimit";
import { getWhatsAppConfig } from "@/lib/whatsapp/config";
import { normalizePhone } from "@/lib/whatsapp/format";
import { WhatsAppError, sendReplyButtons } from "@/lib/whatsapp/graph";
import { buildReminderMessage } from "@/lib/whatsapp/reminderMessage";
import { getWebhookConfig } from "@/lib/whatsapp/webhookConfig";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * "Send WhatsApp reminder now" for ONE prescription dose (the WhatsApp twin of /api/calls/remind). The body is a
 * reference only: the number, language and time come from the stored records. Same checks as the call reminder:
 * confirmed prescription, the dose's revision still current, the dose still open, consent and the allow-list.
 * The message names only the dose time and carries signed Taken / Not yet / Need help buttons.
 */
const Body = z.object({ doseEventId: z.string().min(1).max(200), consent: z.literal(true) }).strict();
const fail = (status: number, code: string, message: string) => NextResponse.json({ error: message, code }, { status });

export async function POST(req: Request) {
  const cfg = getWhatsAppConfig();
  if (!cfg.enabled || cfg.provider !== "meta") return fail(503, "disabled", "WhatsApp reminders are not enabled on this server.");
  const refSecret = getWebhookConfig().refSecret;
  if (!isDbConfigured() || !refSecret) return fail(503, "not_configured", "WhatsApp reminders need the database and the reminder signing secret.");
  const blocked = guard(req, "wa");
  if (blocked) return blocked;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "bad_request", "Invalid request. A dose reference and the patient's consent are required.");
  const { doseEventId } = parsed.data;
  try {
    const ctx = await getDoseContext(doseEventId);
    if (!ctx) return fail(404, "not_found", "Dose not found.");
    if (ctx.rxStatus !== "confirmed" || revisionIdOfDose(doseEventId) !== ctx.currentRevisionId) return fail(409, "superseded", "This dose belongs to an older revision of the prescription.");
    if (!isOpenDose(ctx.doseStatus)) return fail(409, "closed", "The patient has already responded for this dose.");
    if (!ctx.consent) return fail(403, "no_consent", "The patient has not consented to receive messages.");
    const to = normalizePhone(ctx.phone);
    if (!cfg.allowed.includes(to)) return fail(403, "not_allowed", "This number is not on the demo allow-list.");
    const lang = ctx.language === "mr" ? "mr" : "hi";
    const msg = buildReminderMessage({ doseEventId, scheduledAt: (ctx.scheduledAt ?? new Date()).toISOString(), language: lang, refSecret });
    const sid = await sendReplyButtons(to, msg.body, msg.buttons);
    await recordWaEvent({ sid, type: "wa_sent", revisionId: ctx.currentRevisionId!, language: lang }).catch(() => undefined);
    return NextResponse.json({ ok: true, status: "sent" }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof WhatsAppError) {
      if (e.code === "131047") return fail(409, "window_closed", "The patient has not messaged this WhatsApp number in the last 24 hours. Ask them to send \"hi\" first, or use a call reminder.");
      console.warn(`[whatsapp] reminder send failed code=${e.code}`);
      return fail(e.status, "provider_error", e.message);
    }
    console.warn(`[whatsapp] reminder error: ${(e as Error).name}`);
    return fail(502, "network", "Could not send the WhatsApp reminder.");
  }
}
