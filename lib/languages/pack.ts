/**
 * Everything the app needs to know about ONE patient language. A language is added by writing a pack file and
 * registering it in ./index.ts: no other code branches on a language code.
 *
 * Packs are 100% deterministic text: confirmed doctor values are only ever re-spelled (digits to words, unit and
 * form words), never translated or interpreted. Free text the doctor typed (advice, unknown names) passes through.
 */
export interface UnitWords { mg: string; mcg: string; g: string; gm: string; ml: string }
export interface FormWords { tablet: [string, string]; capsule: [string, string]; sachet: [string, string]; teaspoon: [string, string] }

export interface ScriptTemplate {
  /** `firstName` is already stripped of "(synthetic)" and cut to the first word. */
  intro(firstName: string): string;
  /** `n` is digits or words (spoken); `count` is the numeric value, for singular/plural. */
  days(n: string, count: number): string;
  followUp(n: string, count: number): string;
  advice: string;
  close: string;
  /** Appended to every medicine line (Hindi uses the danda). */
  sentenceEnd: string;
  /** "½ tablet", spoken and written. */
  halfTablet: string;
  /** "First medicine" ... for the spoken script, then `ordinalFallback(spokenNumber)` beyond the list. */
  ordinals: string[];
  ordinalFallback(n: string): string;
  /** Slot names for explicit patterns such as 1-0-1 (3 or 4 slots). */
  slots: { 3: readonly [string, string, string]; 4: readonly [string, string, string, string] };
}

export interface LangPack {
  code: string;
  /** English name, e.g. "Kannada". */
  name: string;
  /** Name in its own script, e.g. "ಕನ್ನಡ". */
  nativeName: string;
  /** BCP-47 locale for TwiML <Say>, browser speech synthesis and date formatting. */
  locale: string;
  /** Language code sent to ElevenLabs text-to-speech. */
  ttsLanguageCode: string;
  /** Suffix of the per-language voice env var: ELEVENLABS_TTS_VOICE_ID_<SUFFIX>. */
  voiceEnvSuffix: string;
  /** Browser-voice fallback when no voice for `locale` is installed (accuracy is lower; the UI says so). */
  browserFallbackLocale?: string;
  /**
   * Exposed to users and accepted by every API / zod enum / picker / confirmation snapshot / audio token. A pack with
   * `enabled: false` stays in the registry (so it keeps compiling and can be tested) but is invisible and rejected everywhere.
   */
  enabled: boolean;
  /** True when a doctor must still have a native speaker review the wording before clinical use. */
  needsNativeReview?: boolean;
  /** Integer 1..9999 as words (the caller handles anything else by leaving digits). */
  numberWords(n: number): string;
  script: ScriptTemplate;
  units: UnitWords;
  forms: FormWords;
  /** Spoken spellings of demo-catalog generic names, keyed by lower-case name. Unknown names stay as written. */
  medicineNames: Record<string, string>;
  /** Phrase per frequency code / timing code (see lib/vocab.ts). Must cover every code (checked by scripts/language-check.ts). */
  frequency: Record<string, string>;
  timing: Record<string, string>;
  /** languagePrompt: body text of the interactive language chooser sent after a prescription voice note. */
  whatsapp: { footer: string; voiceCaption: string; languagePrompt: string };
}
