import { NextResponse } from "next/server";
import { z } from "zod";
import { audioTokenSecret, signAudioToken } from "@/lib/audioToken";
import type { RevisionSnapshot } from "@/lib/confirm";
import { latestAudioVersion } from "@/lib/db/audio";
import { isDbConfigured } from "@/lib/db/client";
import { getSendContext, recordWaEvent } from "@/lib/db/whatsapp";
import { guard } from "@/lib/rateLimit";
import { DEMO_DOCTOR } from "@/lib/types";
import { getWhatsAppConfig } from "@/lib/whatsapp/config";
import { buildMessageText, normalizePhone } from "@/lib/whatsapp/format";
import { WhatsAppError, sendAudioLink, sendPrescriptionTemplate, sendText } from "@/lib/whatsapp/graph";
import { sendTwilioMessage } from "@/lib/whatsapp/twilio";
import { sendPrescriptionButtons } from "@/lib/whatsapp/assistant";
import { getWebhookConfig } from "@/lib/whatsapp/webhookConfig";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Sends the STORED latest confirmed revision of a prescription to an allow-listed WhatsApp number. The body is a
 * reference only: no prescription, script or audio content comes from the client. Text is built from the revision's
 * stored script; the voice note is the approved clip (Twilio: sent right away via a signed URL; Meta: sent after the
 * patient taps the quick-reply button, which opens the 24-hour window). Delivery events go to the database.
 */
const Body = z.object({
  prescriptionId: z.string().min(1).max(64),
  revisionId: z.string().min(1).max(64).optional(), // optional guard: must still be the live revision
  to: z.string().regex(/^\+?\d[\d\s-]{7,16}$/).optional(), // defaults to the stored patient phone
  consent: z.literal(true),
}).strict();

const fail = (status: number, code: string, message: string) => NextResponse.json({ error: message, code }, { status });
const noStore = { "cache-control": "no-store" };

export async function POST(req: Request) {
  const cfg = getWhatsAppConfig();
  if (!cfg.enabled) return fail(503, "disabled", "WhatsApp sending is not enabled on this server. The preview below shows what would be sent.");
  if (!isDbConfigured()) return fail(503, "not_configured", "WhatsApp sending reads the confirmed prescription from the database, which is not configured.");
  const blocked = guard(req, "wa");
  if (blocked) return blocked;

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "bad_request", "Invalid request. A prescription reference and the patient's consent are required.");
  const { prescriptionId } = parsed.data;

  try {
    const ctx = await getSendContext(prescriptionId);
    if (!ctx.found) return fail(404, "not_found", "Prescription not found. Confirm it first.");
    const rev = ctx.revision;
    if (!rev || !ctx.patient) return fail(409, "not_confirmed", "Only a confirmed prescription can be sent. Nothing was sent.");
    if (parsed.data.revisionId && parsed.data.revisionId !== rev.id) return fail(409, "stale_revision", "That revision is no longer the latest. Reload and try again.");
    if (!ctx.patient.consent) return fail(403, "no_consent", "The patient has not consented to receive messages (or replied STOP).");

    const to = normalizePhone(parsed.data.to ?? ctx.patient.phone);
    if (!cfg.allowed.includes(to)) return fail(403, "not_allowed", "This number is not on the demo allow-list. Only configured test numbers can receive messages.");

    const snap = rev.snapshot as RevisionSnapshot;
    const lang = snap.patient.language;
    const lines = snap.scripts?.[lang]?.lines;
    if (!lines?.length) return fail(409, "no_script", "The confirmed revision has no patient script. Nothing was sent.");
    const firstName = snap.patient.name.replace(/\s*\(synthetic\)\s*/i, " ").trim().split(" ")[0] || "Patient";

    if (cfg.provider === "twilio") {
      const base = cfg.twilio.publicBaseUrl;
      const sid = await sendTwilioMessage({ to, statusCallback: `${base}/api/whatsapp/twilio-status`, body: buildMessageText(lines, lang) });
      await recordWaEvent({ sid, type: "wa_sent", revisionId: rev.id, language: lang });
      let voiceSent = false;
      const secret = audioTokenSecret();
      const av = secret ? await latestAudioVersion(rev.id, lang) : null;
      if (secret && av !== null) {
        const mediaUrl = `${base}/api/audio/${signAudioToken({ rev: rev.id, lang, av }, secret)}`;
        const vsid = await sendTwilioMessage({ to, mediaUrl, body: lang === "hi" ? "दवा लेने का तरीका सुनें 🔊" : "औषध घेण्याची पद्धत ऐका 🔊" });
        await recordWaEvent({ sid: vsid, type: "wa_voice_sent", revisionId: rev.id, language: lang });
        voiceSent = true;
      }
      return NextResponse.json({ ok: true, status: "sent", revisionVersion: rev.version, voiceNoteQueued: false, voiceNoteSent: voiceSent }, { headers: noStore });
    }

    const av = await latestAudioVersion(rev.id, lang);
    if (cfg.sendMode === "text") {
      // Plain session message: Meta delivers it only if the patient messaged this number in the last 24 hours (else 131047).
      const sid = await sendText(to, buildMessageText(lines, lang));
      await recordWaEvent({ sid, type: "wa_sent", revisionId: rev.id, language: lang });
      let voiceSent = false;
      const secret = audioTokenSecret();
      const base = cfg.twilio.publicBaseUrl;
      if (secret && av !== null && /^https:\/\//.test(base)) {
        const vsid = await sendAudioLink(to, `${base}/api/audio/${signAudioToken({ rev: rev.id, lang, av }, secret)}`);
        await recordWaEvent({ sid: vsid, type: "wa_voice_sent", revisionId: rev.id, language: lang });
        voiceSent = true;
      }
      // Real WhatsApp buttons ("taken / help / listen again") instead of typed options in the text.
      const refSecret = getWebhookConfig().refSecret;
      if (refSecret) await sendPrescriptionButtons(to, ctx.patient.id, lang, refSecret);
      return NextResponse.json({ ok: true, status: "sent", revisionVersion: rev.version, voiceNoteQueued: false, voiceNoteSent: voiceSent, buttonsSent: !!refSecret }, { headers: noStore });
    }
    const sid = await sendPrescriptionTemplate({
      to, lang, patient: firstName, doctor: DEMO_DOCTOR.name, date: new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }),
      buttonPayload: `listen:${rev.id}`,
    });
    await recordWaEvent({ sid, type: "wa_sent", revisionId: rev.id, language: lang });
    return NextResponse.json({ ok: true, status: "sent", revisionVersion: rev.version, voiceNoteQueued: av !== null }, { headers: noStore });
  } catch (e) {
    if (e instanceof WhatsAppError) { console.warn(`[whatsapp] send failed code=${e.code}`); return fail(e.status, "provider_error", e.message); }
    const name = (e as Error).name;
    if (name === "TimeoutError" || name === "AbortError") return fail(504, "timeout", "WhatsApp took too long to respond. Try again.");
    console.warn(`[whatsapp] send error: ${name}`);
    return fail(502, "network", "Could not send the WhatsApp message.");
  }
}
