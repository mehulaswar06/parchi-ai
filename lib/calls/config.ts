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
  const configured = !!sid && !!token && /^\+\d{8,15}$/.test(from) && /^https:\/\//.test(baseUrl) && allowed.length > 0;
  // Optional Twilio extras. Trial accounts reject them, so both are off unless explicitly enabled.
  const machineDetection = process.env.PARCHI_CALLS_MACHINE_DETECTION === "true";
  const statusCallback = process.env.PARCHI_CALLS_STATUS_CALLBACK === "true";
  return { sid, token, from, baseUrl, allowed, flag, configured, enabled: flag && configured, machineDetection, statusCallback };
}

export const CALL_LIMITS = { timeoutMs: 30_000, pollTimeoutMs: 8_000 };
