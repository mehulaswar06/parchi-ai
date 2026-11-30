import "server-only";

/** Single source of truth for AI extraction settings. The key never leaves this module except into the SDK client. */
/** Verified working on 2026-11-30 (gemini-3.8-flash / gemini-4-hydrogen were returning 503 "high demand"). */
export const AI_DEFAULT_MODEL = "gemini-3.5-flash-lite";
export const AI_DEFAULT_FALLBACKS = ["gemini-3.1-flash-lite"];
export const AI_TIMEOUT_MS = 30_000;

export function getAiConfig() {
  const keyConfigured = !!process.env.GEMINI_API_KEY?.trim();
  return {
    provider: "gemini" as const,
    model: process.env.GEMINI_MODEL?.trim() || AI_DEFAULT_MODEL,
    /** Tried in order when the primary model is overloaded (503), out of quota (429) or unavailable (404). */
    fallbackModels: (process.env.GEMINI_FALLBACK_MODELS ?? AI_DEFAULT_FALLBACKS.join(","))
      .split(",").map((m) => m.trim()).filter(Boolean),
    enabled: process.env.PARCHI_ENABLE_AI === "true" && keyConfigured,
    keyConfigured,
  };
}

export const geminiKey = () => process.env.GEMINI_API_KEY?.trim() ?? "";
