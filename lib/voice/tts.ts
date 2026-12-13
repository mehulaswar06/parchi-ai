import { pack, type Language } from "../languages";

/**
 * Pure (no DB, no network, no server-only) pieces of the approved-audio path, so they can be unit-checked.
 * The text spoken is ALWAYS the stored script of the confirmed revision: nothing is translated or re-derived here.
 */

/** Minimal shape of a confirmed revision snapshot (lib/confirm.ts RevisionSnapshot). */
interface SnapshotScripts { scripts?: Partial<Record<Language, { speech?: string }>> }

/** The exact text to synthesize for a revision + language, or "" when the revision has no script for it. */
export const approvedSpeechText = (snapshot: SnapshotScripts, lang: Language): string => snapshot.scripts?.[lang]?.speech?.trim() ?? "";

export const ttsEndpoint = (voiceId: string) => `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`;

/** ElevenLabs request body; `language_code` comes from the language pack (null = omitted, for models that reject it). */
export const ttsBody = (text: string, model: string, lang: Language, withLanguageCode = true) => ({
  text, model_id: model, ...(withLanguageCode ? { language_code: pack(lang).ttsLanguageCode } : {}),
  voice_settings: { stability: 0.6, similarity_boost: 0.75, speed: 0.9 },
});
