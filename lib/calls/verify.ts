import "server-only";
import { validTwilioSignature } from "@/lib/whatsapp/twilio";
import { getCallConfig } from "./config";

/**
 * Twilio signs the exact public URL it called (path + query) plus the sorted POST params. Rebuilt from the configured origin.
 * Demo escape hatch: some free tunnels (e.g. trycloudflare.com) deliver Twilio's request WITHOUT the X-Twilio-Signature header.
 * With PARCHI_CALLS_SKIP_SIGNATURE=true a request with NO signature header is accepted (a present-but-wrong signature is still
 * rejected). The remaining protection is the unguessable per-call key, the number allow-list and the 1-hour record expiry.
 * Never set this in production; use a real HTTPS host (e.g. Cloud Run) where the header arrives intact.
 */
export async function verifiedTwilioRequest(req: Request): Promise<{ ok: boolean; params: URLSearchParams }> {
  const cfg = getCallConfig();
  const u = new URL(req.url);
  const params = new URLSearchParams(req.method === "POST" ? await req.text() : "");
  const header = req.headers.get("x-twilio-signature");
  if (!header && process.env.PARCHI_CALLS_SKIP_SIGNATURE === "true") return { ok: true, params };
  const ok = !!cfg.token && !!cfg.baseUrl && validTwilioSignature(`${cfg.baseUrl}${u.pathname}${u.search}`, params, header, cfg.token);
  return { ok, params };
}
