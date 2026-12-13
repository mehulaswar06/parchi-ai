import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import type { RevisionSnapshot } from "../confirm";
import { TTS_LIMITS, elevenLabsKey, getTtsConfig } from "../voice/config";
import type { AudioLang } from "../audioToken";
import { getDb } from "./client";
import { approvedAudio, prescriptions, revisions } from "./schema";

export class AudioError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

const isMp3 = (b: Buffer) => b.length > 1000 && (b.subarray(0, 3).toString() === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0));

/** ElevenLabs TTS with the configured voice for `lang`. `languageCode` may differ (e.g. "en" spoken by the Hindi voice). */
export async function synthesize(text: string, lang: AudioLang, languageCode: string = lang): Promise<Buffer> {
  const cfg = getTtsConfig();
  const call = (languageCode: string | null) => fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(cfg.voices[lang])}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": elevenLabsKey(), "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({ text, model_id: cfg.model, ...(languageCode ? { language_code: languageCode } : {}), voice_settings: { stability: 0.6, similarity_boost: 0.75, speed: 0.85 } }),
    signal: AbortSignal.timeout(TTS_LIMITS.timeoutMs),
  });
  let res: Response;
  try {
    res = await call(languageCode);
    if (res.status === 400 || res.status === 422) res = await call(null); // some models reject language_code; text is Devanagari
  } catch (e) { throw new AudioError(502, "network", `Could not reach ElevenLabs (${(e as Error).name}).`); }
  if (!res.ok) throw new AudioError(502, "provider_error", `ElevenLabs text-to-speech failed (HTTP ${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!isMp3(buf)) throw new AudioError(502, "invalid_audio", "ElevenLabs returned data that is not a valid MP3.");
  return buf;
}

/** The prescription's live revision, only if the prescription is confirmed. Null otherwise. */
export async function getLatestConfirmedRevision(prescriptionId: string) {
  const [rx] = await getDb().select({ status: prescriptions.status, current: prescriptions.currentRevisionId }).from(prescriptions).where(eq(prescriptions.id, prescriptionId)).limit(1);
  if (!rx || rx.status !== "confirmed" || !rx.current) return null;
  const [rev] = await getDb().select().from(revisions).where(eq(revisions.id, rx.current)).limit(1);
  return rev ?? null;
}

/**
 * Generates and stores clips for the prescription's latest confirmed revision, from that revision's stored script
 * speech text only. Each call stores a NEW audioVersion (existing clips are never overwritten).
 */
export async function generateRevisionAudio(prescriptionId: string, languages: AudioLang[]) {
  const cfg = getTtsConfig();
  if (!cfg.enabled) throw new AudioError(503, "disabled", "ElevenLabs text-to-speech is not enabled on this server.");
  const rev = await getLatestConfirmedRevision(prescriptionId);
  if (!rev) throw new AudioError(409, "not_confirmed", "Prescription has no confirmed revision.");
  const snap = rev.snapshot as RevisionSnapshot;
  const out: { language: AudioLang; audioVersion: number; bytes: number }[] = [];
  for (const language of languages) {
    const text = snap.scripts?.[language]?.speech?.trim();
    if (!text) throw new AudioError(409, "no_script", `Revision has no ${language} script.`);
    if (text.length > TTS_LIMITS.maxChars) throw new AudioError(413, "too_long", "The patient script is too long for a single audio message.");
    const data = await synthesize(text, language);
    const [last] = await getDb().select({ v: approvedAudio.audioVersion }).from(approvedAudio)
      .where(and(eq(approvedAudio.revisionId, rev.id), eq(approvedAudio.language, language))).orderBy(desc(approvedAudio.audioVersion)).limit(1);
    const audioVersion = (last?.v ?? 0) + 1;
    await getDb().insert(approvedAudio).values({
      id: randomUUID(), prescriptionId, revisionId: rev.id, revisionVersion: rev.version, language, audioVersion, data,
      scriptSha256: createHash("sha256").update(text).digest("hex"), model: cfg.model,
    });
    out.push({ language, audioVersion, bytes: data.length });
  }
  return { revisionId: rev.id, revisionVersion: rev.version, clips: out };
}

/** Newest audioVersion for a revision+language (used when minting a token), or null if no clip exists. */
export async function latestAudioVersion(revisionId: string, language: AudioLang): Promise<number | null> {
  const [row] = await getDb().select({ v: approvedAudio.audioVersion }).from(approvedAudio)
    .where(and(eq(approvedAudio.revisionId, revisionId), eq(approvedAudio.language, language))).orderBy(desc(approvedAudio.audioVersion)).limit(1);
  return row?.v ?? null;
}

/**
 * Fetch-time gate: returns the clip only if the revision is STILL the prescription's current revision AND the
 * prescription is confirmed. Superseded revision or missing clip -> null. Never synthesizes.
 */
export async function getServableClip(revisionId: string, language: AudioLang, audioVersion: number) {
  const [clip] = await getDb().select().from(approvedAudio)
    .where(and(eq(approvedAudio.revisionId, revisionId), eq(approvedAudio.language, language), eq(approvedAudio.audioVersion, audioVersion))).limit(1);
  if (!clip) return null;
  const [rx] = await getDb().select({ status: prescriptions.status, current: prescriptions.currentRevisionId }).from(prescriptions).where(eq(prescriptions.id, clip.prescriptionId)).limit(1);
  if (!rx || rx.status !== "confirmed" || rx.current !== revisionId) return null;
  return { data: clip.data, mimeType: clip.mimeType };
}
