import "server-only";
import { CALL_LIMITS, getCallConfig } from "./config";

export class CallError extends Error {
  constructor(message: string, readonly status = 502, readonly code = "provider_error") { super(message); }
}

/**
 * Places a call that fetches its TwiML from `url`. By default only To / From / Url are sent (trial accounts reject extras).
 * Opt-in via env: MachineDetection=Enable (PARCHI_CALLS_MACHINE_DETECTION) and a StatusCallback to /api/calls/result
 * (PARCHI_CALLS_STATUS_CALLBACK). Errors never include the auth token.
 */
export async function placeCall(to: string, url: string, opts: { statusCallbackUrl?: string } = {}): Promise<string> {
  const { sid, token, from, machineDetection, statusCallback } = getCallConfig();
  const form = new URLSearchParams({ To: `+${to.replace(/\D/g, "")}`, From: from, Url: url });
  if (machineDetection) form.set("MachineDetection", "Enable");
  if (statusCallback && opts.statusCallbackUrl) {
    form.set("StatusCallback", opts.statusCallbackUrl);
    form.set("StatusCallbackMethod", "POST");
    for (const ev of ["completed"]) form.append("StatusCallbackEvent", ev);
  }
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Calls.json`, {
    method: "POST",
    headers: { authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" },
    body: form,
    signal: AbortSignal.timeout(CALL_LIMITS.timeoutMs),
  });
  const body = (await res.json().catch(() => ({}))) as { sid?: string; code?: number };
  if (!res.ok || !body.sid) {
    const c = body.code;
    const msg = res.status === 401 ? "Twilio rejected the account SID / auth token."
      : c === 21608 ? "Trial account: this number is not verified in the Twilio console."
      : c === 21215 || c === 13227 ? "Voice calls to this country are not enabled (Twilio geo permissions)."
      : c === 21212 || c === 21606 ? "TWILIO_VOICE_FROM is not a voice-capable number on this account."
      : `Twilio could not place the call (HTTP ${res.status}${c ? `, code ${c}` : ""}).`;
    throw new CallError(msg, res.status === 429 ? 429 : 502, String(c ?? res.status));
  }
  return body.sid;
}

/** Reads one call's current state (used by the status poller). Short timeout; errors never include the auth token. */
export async function fetchCallStatus(callSid: string): Promise<{ status: string; answeredBy: string | null; duration: number | null }> {
  const { sid, token } = getCallConfig();
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Calls/${encodeURIComponent(callSid)}.json`, {
    headers: { authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` },
    cache: "no-store",
    signal: AbortSignal.timeout(CALL_LIMITS.pollTimeoutMs),
  });
  const body = (await res.json().catch(() => ({}))) as { status?: string; answered_by?: string | null; duration?: string | null };
  if (!res.ok || !body.status) throw new CallError(`Twilio status fetch failed (HTTP ${res.status}).`, 502, String(res.status));
  return { status: body.status, answeredBy: body.answered_by ?? null, duration: body.duration && /^\d+$/.test(body.duration) ? Math.min(86400, Number(body.duration)) : null };
}
