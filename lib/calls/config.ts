import "server-only";

/** Server-only config for follow-up calls (Twilio Voice). Reuses the Twilio credentials and demo allow-list of the WhatsApp integration. */
export function getCallConfig() {
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim() ?? "";
  const token = process.env.TWILIO_AUTH_TOKEN?.trim() ?? "";
  const from = process.env.TWILIO_VOICE_FROM?.trim() ?? "";
  const baseUrl = (process.env.PARCHI_PUBLIC_BASE_URL?.trim() ?? "").replace(/\/+$/, "");
  // Digits only, country code included. Calls to any other number are refused.
  const allowed = (process.env.WHATSAPP_ALLOWED_NUMBERS ?? "").split(",").map((n) => n.replace(/\D/g, "")).filter(Boolean);
  const flag = process.env.PARCHI_ENABLE_CALLS === "true";
  // PARCHI_CALL_PROVIDER=bolna places the call through a Bolna voice agent (Hindi, conversational) instead of Twilio TwiML.
  const provider: "twilio" | "bolna" = process.env.PARCHI_CALL_PROVIDER?.trim().toLowerCase() === "bolna" ? "bolna" : "twilio";
  const bolnaKey = process.env.BOLNA_API_KEY?.trim() ?? "";
  const bolnaAgentId = process.env.BOLNA_AGENT_ID?.trim() ?? "";
  const bolnaFrom = process.env.BOLNA_FROM_NUMBER?.trim() ?? ""; // optional; omit to use Bolna's default number
  const twilioConfigured = !!sid && !!token && /^\+\d{8,15}$/.test(from) && /^https:\/\//.test(baseUrl) && allowed.length > 0;
  const configured = provider === "bolna" ? !!bolnaKey && !!bolnaAgentId && allowed.length > 0 : twilioConfigured;
  // Optional Twilio extras. Trial accounts reject them, so both are off unless explicitly enabled.
  const machineDetection = process.env.PARCHI_CALLS_MACHINE_DETECTION === "true";
  const statusCallback = process.env.PARCHI_CALLS_STATUS_CALLBACK === "true";
  return { provider, bolnaKey, bolnaAgentId, bolnaFrom, sid, token, from, baseUrl, allowed, flag, configured, enabled: flag && configured, machineDetection, statusCallback };
}

export const CALL_LIMITS = { timeoutMs: 30_000, pollTimeoutMs: 8_000 };
