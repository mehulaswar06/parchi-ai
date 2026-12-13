import { NextResponse } from "next/server";
import { STT_LIMITS, getTtsConfig, getVoiceConfig } from "@/lib/voice/config";

export const dynamic = "force-dynamic";

/** Reports voice configuration. Never returns the API key itself. */
export function GET() {
  const c = getVoiceConfig();
  const t = getTtsConfig();
  return NextResponse.json(
    {
      provider: c.provider,
      elevenLabsEnabled: c.elevenLabsEnabled,
      elevenLabsFlag: c.elevenLabsFlag,
      keyConfigured: c.keyConfigured,
      model: c.model,
      fallbackModel: c.fallbackModel,
      maxSeconds: STT_LIMITS.maxSeconds,
      stt: { provider: c.provider, model: c.elevenLabsEnabled ? c.model : "browser-speech-recognition", enabled: c.elevenLabsEnabled, configured: c.keyConfigured },
      tts: {
        provider: t.enabled ? "elevenlabs" : "browser",
        model: t.model,
        enabled: t.enabled,
        configured: t.configured,
        flag: t.flag,
        voices: Object.fromEntries(Object.entries(t.voices).map(([l, v]) => [l, !!v])), // presence only
      },
    },
    { headers: { "cache-control": "no-store" } },
  );
}
