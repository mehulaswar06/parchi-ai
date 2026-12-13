import { NextResponse } from "next/server";
import { ConsentInputSchema, wordsToTurns, type ScribeWord } from "@/lib/consultation";
import { guard } from "@/lib/rateLimit";
import { STT_LIMITS, STT_MIME_TYPES, elevenLabsKey, getVoiceConfig } from "@/lib/voice/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ELEVENLABS_STT_URL = "https://api.elevenlabs.io/v1/speech-to-text";

type Fail = { status: number; code: string; message: string };
const fail = ({ status, code, message }: Fail) => NextResponse.json({ error: message, code }, { status });

interface ElevenLabsResult { words?: ScribeWord[]; text?: string; language_code?: string; language_probability?: number; audio_duration_secs?: number }

/** Pull a readable reason out of an ElevenLabs error body without ever echoing request data. */
function describe(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const detail = (body as { detail?: unknown }).detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((d) => (d as { msg?: string }).msg ?? "").join("; ");
  if (detail && typeof detail === "object") {
    const d = detail as { status?: string; message?: string };
    return [d.status, d.message].filter(Boolean).join(": ");
  }
  return "";
}

const looksLikeModelProblem = (status: number, reason: string) =>
  (status === 400 || status === 404 || status === 422) && /model/i.test(reason);

async function callElevenLabs(audio: Blob, filename: string, model: string, diarize: boolean) {
  const form = new FormData();
  form.append("model_id", model);
  form.append("file", audio, filename);
  // No language_code: auto-detect, so mixed Hindi-English is not forced to English.
  form.append("tag_audio_events", "false");
  // Diarization (ElevenLabs Scribe `diarize`): speakers come back as anonymous speaker_id labels on each word.
  // We deliberately do NOT use detect_speaker_roles (agent/customer): the doctor assigns who is who.
  form.append("diarize", diarize ? "true" : "false");
  if (diarize) form.append("timestamps_granularity", "word");
  const res = await fetch(ELEVENLABS_STT_URL, {
    method: "POST",
    headers: { "xi-api-key": elevenLabsKey() },
    body: form,
    signal: AbortSignal.timeout(STT_LIMITS.timeoutMs),
  });
  const body = (await res.json().catch(() => null)) as unknown;
  return { res, body };
}

function mapError(status: number, reason: string): Fail {
  const r = reason.toLowerCase();
  if (status === 401 || r.includes("invalid_api_key") || r.includes("invalid api key"))
    return { status: 502, code: "invalid_key", message: "ElevenLabs rejected the API key. Check ELEVENLABS_API_KEY on the server." };
  if (status === 402 || r.includes("quota") || r.includes("credit") || r.includes("insufficient"))
    return { status: 502, code: "insufficient_credits", message: "ElevenLabs reports insufficient credits or quota for transcription." };
  if (status === 429)
    return { status: 429, code: "rate_limited", message: "ElevenLabs is rate limiting requests. Wait a moment and try again." };
  if (looksLikeModelProblem(status, reason))
    return { status: 502, code: "model_unavailable", message: "The configured ElevenLabs transcription model is unavailable." };
  if (status === 422 || status === 400)
    return { status: 422, code: "audio_rejected", message: `ElevenLabs could not process this audio${reason ? ` (${reason.slice(0, 160)})` : ""}.` };
  return { status: 502, code: "provider_error", message: `ElevenLabs transcription failed (HTTP ${status}).` };
}

export async function POST(req: Request) {
  const cfg = getVoiceConfig();
  if (!cfg.elevenLabsEnabled)
    return fail({ status: 503, code: "disabled", message: "Cloud transcription is not enabled on this server. Use browser speech recognition, typing, or the sample." });
  const blocked = guard(req, "stt");
  if (blocked) return blocked;

  let form: FormData;
  try { form = await req.formData(); } catch { return fail({ status: 400, code: "bad_request", message: "Expected multipart form data with an audio file." }); }

  const audio = form.get("audio");
  if (!(audio instanceof Blob)) return fail({ status: 400, code: "no_audio", message: "No audio was received." });
  if (audio.size === 0) return fail({ status: 400, code: "empty_audio", message: "The recording is empty. Check the microphone and try again." });
  if (audio.size > STT_LIMITS.maxBytes) return fail({ status: 413, code: "too_large", message: "Recording is too large. Keep dictation under 2 minutes." });

  const mime = (audio.type || "").split(";")[0].trim().toLowerCase();
  if (!STT_MIME_TYPES.includes(mime)) return fail({ status: 415, code: "unsupported_type", message: `Unsupported audio format (${mime || "unknown"}).` });

  // Consultation capture: a diarized request is refused unless THIS recording's consent record is attached.
  const diarize = form.get("diarize") === "true";
  if (diarize) {
    let rawConsent: unknown = null;
    try { rawConsent = JSON.parse(String(form.get("consent") ?? "null")); } catch { /* falls through to refusal */ }
    if (!ConsentInputSchema.safeParse(rawConsent).success)
      return fail({ status: 403, code: "consent_required", message: "Recording consent for this recording is required before the conversation can be transcribed." });
  }

  const duration = Number(form.get("durationSec"));
  if (!Number.isFinite(duration) || duration < STT_LIMITS.minSeconds)
    return fail({ status: 400, code: "too_short", message: "Recording is too short. Hold the mic on while you speak." });
  const maxSeconds = diarize ? STT_LIMITS.consultationMaxSeconds : STT_LIMITS.maxSeconds;
  if (duration > maxSeconds + 2)
    return fail({ status: 413, code: "too_long", message: `Recording exceeds ${maxSeconds / 60} minutes.` });

  const ext = mime.includes("mp4") || mime.includes("m4a") || mime.includes("aac") ? "m4a" : mime.includes("ogg") ? "ogg" : mime.includes("wav") ? "wav" : mime.includes("mpeg") ? "mp3" : "webm";
  const filename = `${diarize ? "consultation" : "dictation"}.${ext}`;

  try {
    let model = cfg.model;
    let fallbackUsed = false;
    let { res, body } = await callElevenLabs(audio, filename, model, diarize);

    if (!res.ok && model !== cfg.fallbackModel && looksLikeModelProblem(res.status, describe(body))) {
      model = cfg.fallbackModel;
      fallbackUsed = true;
      ({ res, body } = await callElevenLabs(audio, filename, model, diarize));
    }

    if (!res.ok) {
      const reason = describe(body);
      console.warn(`[voice] ElevenLabs STT error: HTTP ${res.status} model=${model}`); // no key, no transcript, no audio
      return fail(mapError(res.status, reason));
    }

    const data = (body ?? {}) as ElevenLabsResult;
    // Returned verbatim. No spelling correction, normalisation or medical "clean-up" is applied.
    const text = typeof data.text === "string" ? data.text.trim() : "";
    return NextResponse.json(
      {
        text,
        languageCode: data.language_code ?? null,
        languageProbability: data.language_probability ?? null,
        audioDurationSecs: data.audio_duration_secs ?? null,
        // Present only for diarized requests. Anonymous speaker labels; roles are assigned by the doctor in the UI.
        ...(diarize ? { diarized: true, turns: wordsToTurns(Array.isArray(data.words) ? data.words : []) } : {}),
        model,
        fallbackUsed,
        provider: "elevenlabs",
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    const name = (e as Error).name;
    if (name === "TimeoutError" || name === "AbortError")
      return fail({ status: 504, code: "timeout", message: "ElevenLabs took too long to respond. Try a shorter recording." });
    console.warn(`[voice] ElevenLabs STT network failure: ${name}`);
    return fail({ status: 502, code: "network", message: "Could not reach ElevenLabs. Check the server's internet connection." });
  }
  // The audio Blob is only held in memory for this request; nothing is written to disk.
}
