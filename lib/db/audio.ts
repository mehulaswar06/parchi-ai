import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import type { RevisionSnapshot } from "../confirm";
import { pack } from "../languages";
import { TTS_LIMITS, elevenLabsKey, getTtsConfig } from "../voice/config";
import { approvedSpeechText, ttsBody, ttsEndpoint } from "../voice/tts";
import { DuplicateClipVersion, ensureClip, scriptHash, type ClipStore } from "../voice/clipCache";
import { autoAudioLanguages, runAutoAudio, type AutoAudioOutcome } from "../voice/autoAudio";
import type { AudioLang } from "../audioToken";
import { getDb } from "./client";
import { approvedAudio, prescriptions, revisions } from "./schema";

export class AudioError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

const isMp3 = (b: Buffer) => b.length > 1000 && (b.subarray(0, 3).toString() === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0));

async function synthesize(text: string, lang: AudioLang): Promise<Buffer> {
  const cfg = getTtsConfig();
  const call = (withLanguageCode: boolean) => fetch(ttsEndpoint(cfg.voices[lang]), {
    method: "POST",
    headers: { "xi-api-key": elevenLabsKey(), "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify(ttsBody(text, cfg.model, lang, withLanguageCode)),
    signal: AbortSignal.timeout(TTS_LIMITS.timeoutMs),
  });
  let res: Response;
  try {
    res = await call(true);
    if (res.status === 400 || res.status === 422) res = await call(false); // some models reject language_code; text is already in the patient's script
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
  const missing = languages.find((l) => !cfg.languageReady(l));
  if (missing) throw new AudioError(503, "voice_not_configured", `No ElevenLabs voice is configured for ${pack(missing).name} (set ELEVENLABS_TTS_VOICE_ID_${pack(missing).voiceEnvSuffix}).`);
  const out: { language: AudioLang; audioVersion: number; bytes: number }[] = [];
  for (const language of languages) {
    const text = approvedSpeechText(snap, language);
    if (!text) throw new AudioError(409, "no_script", `Revision has no ${language} script.`);
    if (text.length > TTS_LIMITS.maxChars) throw new AudioError(413, "too_long", "The patient script is too long for a single audio message.");
    const data = await synthesize(text, language);
    const [last] = await getDb().select({ v: approvedAudio.audioVersion }).from(approvedAudio)
      .where(and(eq(approvedAudio.revisionId, rev.id), eq(approvedAudio.language, language))).orderBy(desc(approvedAudio.audioVersion)).limit(1);
    const audioVersion = (last?.v ?? 0) + 1;
    await getDb().insert(approvedAudio).values({
      id: randomUUID(), prescriptionId, revisionId: rev.id, revisionVersion: rev.version, language, audioVersion, data,
      scriptSha256: scriptHash(text), model: cfg.model,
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
  // Pinned to the script text: a clip whose hash no longer equals the revision's stored speech is never served.
  const [rev] = await getDb().select({ snapshot: revisions.snapshot }).from(revisions).where(eq(revisions.id, revisionId)).limit(1);
  if (!rev || scriptHash(approvedSpeechText(rev.snapshot as RevisionSnapshot, language)) !== clip.scriptSha256) return null;
  const [rx] = await getDb().select({ status: prescriptions.status, current: prescriptions.currentRevisionId }).from(prescriptions).where(eq(prescriptions.id, clip.prescriptionId)).limit(1);
  if (!rx || rx.status !== "confirmed" || rx.current !== revisionId) return null;
  return { data: clip.data, mimeType: clip.mimeType };
}

/**
 * Cache-or-generate for the prescription's live confirmed revision: reuses the newest clip pinned to the current script
 * text, otherwise synthesizes and stores a NEW audioVersion. Used by auto-generation on confirmation and by on-request
 * language choices (WhatsApp). Throws AudioError like generateRevisionAudio.
 */
export async function ensureRevisionAudio(prescriptionId: string, language: AudioLang, expectRevisionId?: string) {
  const cfg = getTtsConfig();
  if (!cfg.enabled) throw new AudioError(503, "disabled", "ElevenLabs text-to-speech is not enabled on this server.");
  const rev = await getLatestConfirmedRevision(prescriptionId);
  if (!rev || (expectRevisionId && rev.id !== expectRevisionId)) throw new AudioError(409, "not_confirmed", "Prescription has no live confirmed revision.");
  if (!cfg.languageReady(language)) throw new AudioError(503, "voice_not_configured", `No ElevenLabs voice is configured for ${pack(language).name} (set ELEVENLABS_TTS_VOICE_ID_${pack(language).voiceEnvSuffix}).`);
  const text = approvedSpeechText(rev.snapshot as RevisionSnapshot, language);
  if (!text) throw new AudioError(409, "no_script", `Revision has no ${language} script.`);
  if (text.length > TTS_LIMITS.maxChars) throw new AudioError(413, "too_long", "The patient script is too long for a single audio message.");
  const store: ClipStore = {
    list: async (revisionId, l) => getDb().select({ audioVersion: approvedAudio.audioVersion, scriptSha256: approvedAudio.scriptSha256 }).from(approvedAudio).where(and(eq(approvedAudio.revisionId, revisionId), eq(approvedAudio.language, l))),
    insert: async (row) => {
      try {
        await getDb().insert(approvedAudio).values({ id: randomUUID(), prescriptionId, revisionId: row.revisionId, revisionVersion: rev.version, language: row.language, audioVersion: row.audioVersion, data: row.data, scriptSha256: row.scriptSha256, model: cfg.model });
      } catch (e) {
        if (String((e as Error)?.message ?? "") + String((e as { cause?: Error })?.cause?.message ?? "").includes("approved_audio_key_uq")) throw new DuplicateClipVersion();
        throw e;
      }
    },
  };
  const r = await ensureClip(store, synthesize, { revisionId: rev.id, language, text });
  return { revisionId: rev.id, language, ...r };
}

/**
 * Confirmation hook (parchi-ai-9tu): patient language + one fallback, no manual step. Never throws and is meant to run
 * AFTER the confirm response (Next `after`), so neither the doctor nor any call waits on synthesis. Failures are logged
 * by error code only and can be retried with the doctor audio endpoint or on request.
 */
export async function autoGenerateApprovedAudio(prescriptionId: string, revisionId: string, patientLanguage: AudioLang): Promise<AutoAudioOutcome[]> {
  const cfg = getTtsConfig();
  if (!cfg.enabled) return [];
  const out = await runAutoAudio({ ready: cfg.languageReady, ensure: (l) => ensureRevisionAudio(prescriptionId, l, revisionId) }, autoAudioLanguages(patientLanguage));
  for (const o of out) if (o.status === "failed") console.warn(`[audio] auto-generation failed (${o.language}): ${o.error}`);
  return out;
}
