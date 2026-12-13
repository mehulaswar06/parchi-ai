import "server-only";

/** Server-only WhatsApp Cloud API configuration. Tokens and secrets are read here and never returned or logged. */
export function getWhatsAppConfig() {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim() ?? "";
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() ?? "";
  // Either name works; the webhook historically read META_APP_SECRET.
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim() || process.env.META_APP_SECRET?.trim() || "";
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN?.trim() ?? "";
  // Digits only, country code included (e.g. 919876543210). Sends are refused to anything not listed here.
  const allowed = (process.env.WHATSAPP_ALLOWED_NUMBERS ?? "").split(",").map((n) => n.replace(/\D/g, "")).filter(Boolean);
  // "twilio" (default: sandbox needs no business verification) or "meta" (WhatsApp Cloud API direct).
  const provider = process.env.WHATSAPP_PROVIDER?.trim().toLowerCase() === "meta" ? ("meta" as const) : ("twilio" as const);
  const twilio = {
    accountSid: process.env.TWILIO_ACCOUNT_SID?.trim() ?? "",
    authToken: process.env.TWILIO_AUTH_TOKEN?.trim() ?? "",
    from: (process.env.TWILIO_WHATSAPP_FROM?.trim() || "whatsapp:+14155238886").replace(/^(whatsapp:)?/, "whatsapp:"),
    // Public https origin of this app: Twilio fetches the PDF / voice note from it, so localhost will not work.
    publicBaseUrl: (process.env.PARCHI_PUBLIC_BASE_URL?.trim() ?? "").replace(/\/+$/, ""),
  };
  const metaConfigured = !!token && !!phoneId && !!appSecret && !!verifyToken && allowed.length > 0;
  const twilioConfigured = !!twilio.accountSid && !!twilio.authToken && /^https:\/\//.test(twilio.publicBaseUrl) && allowed.length > 0;
  const configured = provider === "meta" ? metaConfigured : twilioConfigured;
  return {
    provider, twilio,
    flag: process.env.PARCHI_ENABLE_WHATSAPP === "true",
    enabled: process.env.PARCHI_ENABLE_WHATSAPP === "true" && configured,
    configured,
    token, phoneId, appSecret, verifyToken, allowed,
    graphVersion: process.env.WHATSAPP_GRAPH_VERSION?.trim() || "v23.0",
    templateName: process.env.WHATSAPP_TEMPLATE_NAME?.trim() || "parchi_prescription",
    // "text" (default): plain session messages, deliverable only inside the 24-hour window the patient opens by messaging.
    // "template": the approved utility template for the prescription notice.
    sendMode: process.env.WHATSAPP_SEND_MODE?.trim().toLowerCase() === "template" ? ("template" as const) : ("text" as const),
  };
}

export const WA_LIMITS = { maxPdfBytes: 2 * 1024 * 1024, maxAudioBytes: 8 * 1024 * 1024, timeoutMs: 30_000, maxPending: 200, pendingTtlMs: 24 * 60 * 60 * 1000, mediaTtlMs: 60 * 60 * 1000, maxMedia: 40 };
