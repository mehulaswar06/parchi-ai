import "server-only";
import { CALL_LIMITS, getCallConfig } from "./config";
import { mapBolnaStatus } from "./bolnaPayload";
import { isLanguage } from "../languages";
import { CallError } from "./twilio";

const BASE = "https://api.bolna.ai";

/**
 * Places an outbound call through a Bolna voice agent (PARCHI_CALL_PROVIDER=bolna). `userData` must carry NO health data (language,
 * opaque call_key, purpose only): the approved script is released only by the PIN-gated tool endpoint.
 * Returns Bolna's execution_id (stored in calls.call_sid). Errors never include the API key.
 */
export async function placeBolnaCall(to: string, userData: Record<string, string>): Promise<string> {
  // agent_data.language must be a registry code (hi | mr | kn | en): the agent switches its voice/language from it.
  if (userData.language !== undefined && !isLanguage(userData.language)) throw new CallError("Unsupported call language.", 400, "bad_language");
  const { bolnaKey, bolnaAgentId, bolnaFrom } = getCallConfig();
  const res = await fetch(`${BASE}/call`, {
    method: "POST",
    headers: { authorization: `Bearer ${bolnaKey}`, "content-type": "application/json" },
    body: JSON.stringify({
      agent_id: bolnaAgentId,
      recipient_phone_number: `+${to.replace(/\D/g, "")}`,
      ...(bolnaFrom ? { from_phone_number: bolnaFrom } : {}),
      user_data: userData,
    }),
    signal: AbortSignal.timeout(CALL_LIMITS.timeoutMs),
  });
  const body = (await res.json().catch(() => ({}))) as { execution_id?: string };
  if (!res.ok || !body.execution_id) {
    const msg = res.status === 401 || res.status === 403 ? "Bolna rejected the API key."
      : res.status === 402 ? "Bolna wallet has insufficient credits."
      : res.status === 429 ? "Bolna is rate limiting calls. Try again shortly."
      : `Bolna could not place the call (HTTP ${res.status}).`;
    throw new CallError(msg, res.status === 429 ? 429 : 502, String(res.status));
  }
  return body.execution_id;
}

export { mapBolnaStatus };

export async function fetchBolnaStatus(executionId: string): Promise<{ status: string; answeredBy: string | null }> {
  const { bolnaKey } = getCallConfig();
  const res = await fetch(`${BASE}/executions/${encodeURIComponent(executionId)}`, {
    headers: { authorization: `Bearer ${bolnaKey}` },
    cache: "no-store",
    signal: AbortSignal.timeout(CALL_LIMITS.pollTimeoutMs),
  });
  const body = (await res.json().catch(() => ({}))) as { status?: string; answered_by_voice_mail?: boolean };
  if (!res.ok || !body.status) throw new CallError(`Bolna status fetch failed (HTTP ${res.status}).`, 502, String(res.status));
  return { status: mapBolnaStatus(body.status), answeredBy: body.answered_by_voice_mail ? "machine" : null };
}
