import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { WA_LIMITS, getWhatsAppConfig } from "./config";
import { WhatsAppError } from "./graph";

/** Twilio WhatsApp (sandbox or production sender). Errors never include the auth token. */
export async function sendTwilioMessage(o: { to: string; body: string; mediaUrl?: string; statusCallback?: string }): Promise<string> {
  const { twilio } = getWhatsAppConfig();
  const form = new URLSearchParams({ From: twilio.from, To: `whatsapp:+${o.to.replace(/\D/g, "")}`, Body: o.body });
  if (o.mediaUrl) form.set("MediaUrl", o.mediaUrl);
  if (o.statusCallback) form.set("StatusCallback", o.statusCallback);
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilio.accountSid)}/Messages.json`, {
    method: "POST",
    headers: { authorization: `Basic ${Buffer.from(`${twilio.accountSid}:${twilio.authToken}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" },
    body: form,
    signal: AbortSignal.timeout(WA_LIMITS.timeoutMs),
  });
  const body = (await res.json().catch(() => ({}))) as { sid?: string; code?: number; message?: string };
  if (!res.ok || !body.sid) {
    const code = body.code;
    const msg = res.status === 401 ? "Twilio rejected the account SID / auth token."
      : code === 63016 || code === 63007 ? "The patient has not joined the Twilio sandbox (or the 24-hour window closed). Ask them to send the join code again."
      : code === 21211 || code === 21608 ? "That number is not valid or not enabled for the sandbox."
      : code === 63018 ? "Twilio's WhatsApp daily message limit was reached."
      : `Twilio request failed (HTTP ${res.status}${code ? `, code ${code}` : ""}).`;
    throw new WhatsAppError(msg, res.status === 401 ? 502 : res.status === 429 ? 429 : 502, String(code ?? res.status));
  }
  return body.sid;
}

/** Twilio signs url + sorted POST params (HMAC-SHA1, base64) in X-Twilio-Signature. */
/** The URL with and without its default port: Twilio signs either form (twilio-node's validateRequest accepts both). */
function urlVariants(url: string): string[] {
  try {
    const u = new URL(url);
    const port = u.protocol === "https:" ? "443" : u.protocol === "http:" ? "80" : "";
    if (!port) return [url];
    const withPort = `${u.protocol}//${u.hostname}:${port}${u.pathname}${u.search}`;
    const without = `${u.protocol}//${u.hostname}${u.pathname}${u.search}`;
    return [...new Set([url, withPort, without])];
  } catch { return [url]; }
}

export function validTwilioSignature(url: string, params: URLSearchParams, header: string | null, authToken: string) {
  if (!header) return false;
  const given = Buffer.from(header, "base64");
  const body = [...params.keys()].sort().map((k) => k + (params.get(k) ?? "")).join("");
  return urlVariants(url).some((candidate) => {
    const expected = createHmac("sha1", authToken).update(candidate + body).digest();
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
