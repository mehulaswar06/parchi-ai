import "server-only";
import { elevenLabsKey, getVoiceConfig, STT_FALLBACK_MODEL } from "../voice/config";
import { getWhatsAppConfig } from "./config";

/** WhatsApp voice notes are short; anything larger is refused before download completes. */
const MAX_VOICE_BYTES = 8 * 1024 * 1024;

/**
 * Downloads a patient's voice note from the Meta Cloud API. Two steps: the media id resolves to a short-lived URL,
 * which needs the same bearer token. The bytes stay in memory and are never stored.
 */
export async function downloadVoiceNote(mediaId: string): Promise<{ bytes: Buffer; mime: string } | null> {
  const cfg = getWhatsAppConfig();
  if (!cfg.token || !/^[0-9A-Za-z_-]{1,200}$/.test(mediaId)) return null;
  const auth = { authorization: `Bearer ${cfg.token}` };
  const meta = await fetch(`https://graph.facebook.com/${cfg.graphVersion}/${mediaId}`, { headers: auth, signal: AbortSignal.timeout(15_000) });
  if (!meta.ok) return null;
  const m = (await meta.json().catch(() => ({}))) as { url?: string; mime_type?: string; file_size?: number };
  if (!m.url || (m.file_size ?? 0) > MAX_VOICE_BYTES || !/^https:\/\//.test(m.url)) return null;
  const res = await fetch(m.url, { headers: auth, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_VOICE_BYTES) return null;
  return { bytes, mime: (m.mime_type ?? res.headers.get("content-type") ?? "audio/ogg").split(";")[0].trim() };
}

/** ElevenLabs speech-to-text (language auto-detected, so Hindi/Marathi/English mixes work). Returns text or null. */
export async function transcribeVoiceNote(audio: { bytes: Buffer; mime: string }): Promise<string | null> {
  const key = elevenLabsKey();
  if (!key) return null;
  const ext = audio.mime.includes("ogg") ? "ogg" : audio.mime.includes("mpeg") ? "mp3" : audio.mime.includes("mp4") || audio.mime.includes("aac") ? "m4a" : "audio";
  const attempt = async (model: string) => {
    const form = new FormData();
    form.append("model_id", model);
    form.append("file", new Blob([new Uint8Array(audio.bytes)], { type: audio.mime }), `voice-note.${ext}`);
    form.append("tag_audio_events", "false");
    form.append("diarize", "false");
    return fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: form, signal: AbortSignal.timeout(45_000) });
  };
  let res = await attempt(getVoiceConfig().model);
  if (!res.ok && res.status !== 401) res = await attempt(STT_FALLBACK_MODEL); // e.g. the medical model not enabled on the account
  if (!res.ok) return null;
  const out = (await res.json().catch(() => ({}))) as { text?: string };
  const text = out.text?.replace(/\s+/g, " ").trim() ?? "";
  return text ? text.slice(0, 500) : null;
}
