import "server-only";
import { LANGUAGE_CODES, LANGUAGES, isLanguage, type Language } from "../languages";

/** Server-only ElevenLabs STT configuration. The key is read here and never returned or logged. */
export const STT_FALLBACK_MODEL = "scribe_v2";
export const STT_LIMITS = {
  maxBytes: 8 * 1024 * 1024, // 2 min of opus/aac is ~1-2 MB
  minSeconds: 0.5,
  maxSeconds: 120,
  consultationMaxSeconds: 180, // a short consultation; keeps the transcript within the stored-size limits
  timeoutMs: 60_000,
};
/** Container types MediaRecorder produces in Chrome/Edge/Firefox (webm/ogg) and Safari (mp4/aac), plus common uploads. */
export const STT_MIME_TYPES = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/aac", "audio/x-m4a", "audio/wav", "audio/x-wav", "video/webm"];

export function getVoiceConfig() {
  const keyConfigured = !!process.env.ELEVENLABS_API_KEY?.trim();
  const enabled = process.env.PARCHI_ENABLE_ELEVENLABS === "true" && keyConfigured;
  const model = process.env.ELEVENLABS_STT_MODEL?.trim() || "scribe_v2_medical";
  return {
    provider: enabled ? ("elevenlabs" as const) : ("browser" as const),
    elevenLabsEnabled: enabled,
    elevenLabsFlag: process.env.PARCHI_ENABLE_ELEVENLABS === "true",
    keyConfigured,
    model,
    fallbackModel: STT_FALLBACK_MODEL,
  };
}

export const elevenLabsKey = () => process.env.ELEVENLABS_API_KEY?.trim() ?? "";

/** ElevenLabs TTS (reuses ELEVENLABS_API_KEY). Per-language voice overrides fall back to the default voice. */
export const TTS_LIMITS = { maxChars: 4500, timeoutMs: 90_000 };
export function getTtsConfig() {
  const keyConfigured = !!process.env.ELEVENLABS_API_KEY?.trim();
  const fallback = process.env.ELEVENLABS_TTS_VOICE_ID?.trim() || "";
  // One voice per registry language: ELEVENLABS_TTS_VOICE_ID_<SUFFIX>, else the shared default voice.
  const voices = Object.fromEntries(LANGUAGE_CODES.map((l) => [l, process.env[`ELEVENLABS_TTS_VOICE_ID_${LANGUAGES[l].voiceEnvSuffix}`]?.trim() || fallback])) as Record<Language, string>;
  // TTS is on when the key and at least one language voice exist; each language is still gated on its own voice (languageReady).
  const configured = keyConfigured && Object.values(voices).some(Boolean);
  return {
    provider: "elevenlabs" as const,
    model: process.env.ELEVENLABS_TTS_MODEL?.trim() || "eleven_v3",
    flag: process.env.PARCHI_ENABLE_TTS === "true",
    enabled: process.env.PARCHI_ENABLE_TTS === "true" && configured,
    configured,
    keyConfigured,
    voices,
    /** True when this language is enabled and has a voice (generation for a language without one is refused with a clear error). */
    languageReady: (l: Language) => keyConfigured && isLanguage(l) && !!voices[l],
  };
}
