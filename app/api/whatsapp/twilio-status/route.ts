import { isDbConfigured } from "@/lib/db/client";
import { recordDeliveryStatus } from "@/lib/db/whatsapp";
import { getWhatsAppConfig } from "@/lib/whatsapp/config";
import { validTwilioSignature } from "@/lib/whatsapp/twilio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Twilio message status callback (sent/delivered/read/failed). Signature-checked; stored as delivery events. */
export async function POST(req: Request) {
  const cfg = getWhatsAppConfig();
  if (cfg.provider !== "twilio" || !cfg.configured || !isDbConfigured()) return new Response("Not configured", { status: 503 });
  const params = new URLSearchParams(await req.text());
  // Twilio signs the exact public URL it called, so rebuild it from the configured origin.
  const url = `${cfg.twilio.publicBaseUrl}/api/whatsapp/twilio-status`;
  if (!validTwilioSignature(url, params, req.headers.get("x-twilio-signature"), cfg.twilio.authToken)) return new Response("Bad signature", { status: 401 });
  const sid = params.get("MessageSid"), status = params.get("MessageStatus");
  try { if (sid && status) await recordDeliveryStatus(sid, status); }
  catch (e) { console.warn(`[whatsapp] status store failed: ${(e as Error).name}`); return new Response("", { status: 500 }); } // Twilio retries
  return new Response("", { status: 204 });
}
