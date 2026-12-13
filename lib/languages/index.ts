import { en } from "./en";
import { hi } from "./hi";
import { kn } from "./kn";
import { mr } from "./mr";
import type { LangPack } from "./pack";

/**
 * THE per-language registry. To add a language: write lib/languages/<code>.ts and add it here (and add its
 * ELEVENLABS_TTS_VOICE_ID_<SUFFIX> to .env.example). Nothing else branches on a language code.
 * A pack with `enabled: false` (Kannada today) is kept for typing and tests but is NOT exposed: it is absent from
 * LANGUAGE_CODES (pickers, zod enums, confirmation scripts, audio generation) and rejected by isLanguage.
 */
export const LANGUAGES = { hi, mr, kn, en } as const satisfies Record<string, LangPack>;

/** Every registered code, including disabled packs. Only for typing and tests; use LANGUAGE_CODES for anything user-facing. */
export type Language = keyof typeof LANGUAGES;
export const ALL_LANGUAGE_CODES = Object.keys(LANGUAGES) as [Language, ...Language[]];

/** Enabled languages in display order. Tuple form for zod enums: `z.enum(LANGUAGE_CODES)`. */
export const LANGUAGE_CODES = ALL_LANGUAGE_CODES.filter((c) => LANGUAGES[c].enabled) as [Language, ...Language[]];
export const LANGUAGE_LIST: readonly LangPack[] = LANGUAGE_CODES.map((c) => LANGUAGES[c]);

export const DEFAULT_LANGUAGE: Language = "hi";
/** True only for an ENABLED language code. */
export const isLanguage = (v: unknown): v is Language => typeof v === "string" && Object.prototype.hasOwnProperty.call(LANGUAGES, v) && LANGUAGES[v as Language].enabled;
export const pack = (l: Language): LangPack => LANGUAGES[l];
/** "Hindi" */
export const languageName = (l: Language) => LANGUAGES[l].name;
/** "हिंदी Hindi" (picker label) */
export const languageLabel = (l: Language) => (LANGUAGES[l].nativeName === LANGUAGES[l].name ? LANGUAGES[l].name : `${LANGUAGES[l].nativeName} ${LANGUAGES[l].name}`);

export type { LangPack } from "./pack";
