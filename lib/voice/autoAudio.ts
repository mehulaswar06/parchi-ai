import { DEFAULT_LANGUAGE, LANGUAGE_CODES, type Language } from "../languages";

/**
 * Pure planning + fault-isolated runner for the audio generated automatically when a prescription is confirmed
 * (parchi-ai-9tu). Confirmation never waits on this: the route schedules it after the response, and Bolna voice calls
 * speak the script text themselves, so no call path ever blocks on synthesis.
 */

/** First enabled entry wins. Regional languages fall back to Hindi; Hindi and English fall back to each other. */
const FALLBACK_PREFERENCE: Partial<Record<Language, Language[]>> = { hi: ["en"], mr: ["hi", "en"], en: ["hi"], kn: ["hi", "en"] };

/** The patient's language plus exactly one fallback (both enabled, distinct). Other languages are generated on request. */
export function autoAudioLanguages(patient: Language, enabled: readonly Language[] = LANGUAGE_CODES): Language[] {
  const primary = enabled.includes(patient) ? patient : enabled.includes(DEFAULT_LANGUAGE) ? DEFAULT_LANGUAGE : enabled[0];
  if (!primary) return [];
  const fallback = [...(FALLBACK_PREFERENCE[primary] ?? []), ...enabled].find((l) => l !== primary && enabled.includes(l));
  return fallback ? [primary, fallback] : [primary];
}

export type AutoAudioStatus = "generated" | "cached" | "skipped_not_ready" | "failed";
export interface AutoAudioOutcome { language: Language; status: AutoAudioStatus; audioVersion?: number; error?: string }
export interface AutoAudioDeps {
  /** Voice configured + TTS enabled for this language. */
  ready(language: Language): boolean;
  ensure(language: Language): Promise<{ audioVersion: number; cached: boolean }>;
}

/** Never throws: one language failing (or not being configured) never blocks the other. */
export async function runAutoAudio(deps: AutoAudioDeps, languages: Language[]): Promise<AutoAudioOutcome[]> {
  return Promise.all(languages.map(async (language): Promise<AutoAudioOutcome> => {
    if (!deps.ready(language)) return { language, status: "skipped_not_ready" };
    try {
      const r = await deps.ensure(language);
      return { language, status: r.cached ? "cached" : "generated", audioVersion: r.audioVersion };
    } catch (e) { return { language, status: "failed", error: (e as { code?: string }).code ?? (e as Error).name }; }
  }));
}
