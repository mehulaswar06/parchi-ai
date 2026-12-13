import { NextResponse } from "next/server";
import { z } from "zod";
import { buildPatientScript, scriptToSpeech } from "@/lib/script";
import type { DraftMedicine, DraftState } from "@/lib/types";
import { fingerprint } from "@/lib/validate";
import { LANGUAGE_CODES, LANGUAGES } from "@/lib/languages";
import { guard } from "@/lib/rateLimit";
import { TTS_LIMITS, elevenLabsKey, getTtsConfig } from "@/lib/voice/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Patient instruction audio. The client never sends free text to speak: it sends the CONFIRMED draft plus the
 * confirmation fingerprint; the server re-checks the fingerprint and builds the script itself from those fields.
 */
const Med = z.object({
  name: z.string().nullable(), strength: z.string().nullable(), dose: z.string().nullable(),
  frequency: z.string().nullable(), timing: z.string().nullable(), duration_days: z.number().int().positive().nullable(),
});
const Body = z.object({
  prescriptionId: z.string().min(1).max(64),
  fingerprint: z.string().regex(/^[0-9a-f]{8}$/),
  language: z.enum(LANGUAGE_CODES),
  patientFirstName: z.string().trim().min(1).max(60),
  draft: z.object({
    diagnosis: z.string().nullable(),
    medicines: z.array(Med).max(20),
    advice: z.array(z.string().max(500)).max(20),
    follow_up_days: z.number().int().positive().nullable(),
  }),
});

const fail = (status: number, code: string, message: string) => NextResponse.json({ error: message, code }, { status });

function mapError(status: number, body: string): [number, string, string] {
  const b = body.toLowerCase();
  if (status === 401 && b.includes("missing_permissions")) return [502, "missing_permission", "The ElevenLabs key lacks text-to-speech permission."];
  if (status === 401) return [502, "invalid_key", "ElevenLabs rejected the API key. Check ELEVENLABS_API_KEY on the server."];
  if (status === 402 || b.includes("quota_exceeded") || b.includes("insufficient") || b.includes("credits"))
    return [502, "insufficient_credits", "ElevenLabs reports insufficient credits for text-to-speech."];
  if (status === 429) return [429, "rate_limited", "ElevenLabs is rate limiting requests. Try again shortly."];
  if (status === 404 || b.includes("voice_not_found")) return [502, "voice_unavailable", "The configured ElevenLabs voice is unavailable. Check ELEVENLABS_TTS_VOICE_ID."];
  if (b.includes("model")) return [502, "model_unavailable", "The configured ElevenLabs TTS model is unavailable. Check ELEVENLABS_TTS_MODEL."];
  if (b.includes("language")) return [400, "unsupported_language", "The selected language is not supported by the configured TTS model."];
  return [502, "provider_error", `ElevenLabs text-to-speech failed (HTTP ${status}).`];
}

async function synthesize(voice: string, model: string, text: string, languageCode: string | null) {
  return fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": elevenLabsKey(), "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({ text, model_id: model, ...(languageCode ? { language_code: languageCode } : {}), voice_settings: { stability: 0.6, similarity_boost: 0.75, speed: 0.9 } }),
    signal: AbortSignal.timeout(TTS_LIMITS.timeoutMs),
  });
}

export async function POST(req: Request) {
  const cfg = getTtsConfig();
  if (!cfg.enabled) return fail(503, "disabled", "ElevenLabs text-to-speech is not enabled on this server. Use the browser voice fallback.");
  const blocked = guard(req, "tts");
  if (blocked) return blocked;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "bad_request", `Invalid request. Language must be one of: ${LANGUAGE_CODES.map((c) => `${LANGUAGES[c].name} (${c})`).join(", ")}.`);
  const { draft, language, fingerprint: fp, patientFirstName } = parsed.data;

  // Confirmation-state check: the draft must be exactly what the doctor confirmed.
  const asState: DraftState = { ...draft, medicines: draft.medicines.map((m) => ({ ...m, id: "", catalogId: null, nameVerified: false, spoken: "", clarify: [], notes: [] }) as DraftMedicine) };
  if (fingerprint(asState) !== fp) return fail(409, "not_confirmed", "This prescription content does not match its doctor confirmation. Reconfirm before generating audio.");
  if (draft.medicines.some((m) => !m.name || !m.strength || !m.dose || !m.frequency || !m.duration_days))
    return fail(409, "incomplete", "Confirmed prescription has incomplete medicine fields. Audio was not generated.");

  const text = scriptToSpeech(buildPatientScript(asState, { name: patientFirstName }, language, { spoken: true }));
  if (text.length > TTS_LIMITS.maxChars) return fail(413, "too_long", "The patient script is too long for a single audio message.");

  if (!cfg.languageReady(language)) return fail(503, "voice_not_configured", `No ElevenLabs voice is configured for ${LANGUAGES[language].name} (set ELEVENLABS_TTS_VOICE_ID_${LANGUAGES[language].voiceEnvSuffix}).`);
  const voice = cfg.voices[language];
  const started = Date.now();
  try {
    let res = await synthesize(voice, cfg.model, text, LANGUAGES[language].ttsLanguageCode);
    if (!res.ok && (res.status === 400 || res.status === 422)) {
      const body = await res.text();
      // Some models reject language_code; retry once without it (the text is already in the patient's script).
      if (/language/i.test(body)) res = await synthesize(voice, cfg.model, text, null);
      else { const [s, c, m] = mapError(res.status, body); console.warn(`[tts] ElevenLabs error http=${res.status} code=${c}`); return fail(s, c, m); }
    }
    if (!res.ok) {
      const body = await res.text();
      const [s, c, m] = mapError(res.status, body);
      console.warn(`[tts] ElevenLabs error http=${res.status} code=${c} model=${cfg.model}`); // no key, no script
      return fail(s, c, m);
    }
    const audio = Buffer.from(await res.arrayBuffer());
    if (audio.length < 1000 || !(audio.subarray(0, 3).toString() === "ID3" || (audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0)))
      return fail(502, "invalid_audio", "ElevenLabs returned data that is not a valid MP3.");
    return new NextResponse(audio, {
      status: 200,
      headers: {
        "content-type": "audio/mpeg",
        "cache-control": "no-store",
        "x-parchi-tts-provider": "elevenlabs",
        "x-parchi-tts-model": cfg.model,
        "x-parchi-tts-voice": voice,
        "x-parchi-tts-chars": String(text.length),
        "x-parchi-tts-latency-ms": String(Date.now() - started),
      },
    });
  } catch (e) {
    const name = (e as Error).name;
    if (name === "TimeoutError" || name === "AbortError") return fail(504, "timeout", "ElevenLabs took too long to generate audio. Try again.");
    console.warn(`[tts] ElevenLabs network failure: ${name}`);
    return fail(502, "network", "Could not reach ElevenLabs.");
  }
}
