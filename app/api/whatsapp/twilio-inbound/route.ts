import { isDbConfigured } from "@/lib/db/client";
import { getWhatsAppConfig } from "@/lib/whatsapp/config";
import { handleInbound } from "@/lib/whatsapp/inbound";
import { validTwilioSignature } from "@/lib/whatsapp/twilio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Twilio "when a message comes in" webhook: patient replies (1 taken, 2 help, STOP) map to the shared response model. */
export async function POST(req: Request) {
  const cfg = getWhatsAppConfig();
  if (cfg.provider !== "twilio" || !cfg.configured || !isDbConfigured()) return new Response("Not configured", { status: 503 });
  const params = new URLSearchParams(await req.text());
  const url = `${cfg.twilio.publicBaseUrl}/api/whatsapp/twilio-inbound`;
  if (!validTwilioSignature(url, params, req.headers.get("x-twilio-signature"), cfg.twilio.authToken)) return new Response("Bad signature", { status: 401 });
  try {
    await handleInbound({ from: (params.get("From") ?? "").replace(/^whatsapp:/, ""), text: params.get("Body"), payload: params.get("ButtonPayload") });
  } catch (e) { console.warn(`[whatsapp] inbound failed: ${(e as Error).name}`); return new Response("", { status: 500 }); }
  return new Response("<Response/>", { status: 200, headers: { "content-type": "text/xml" } });
}
