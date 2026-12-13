/**
 * Pure outbound-call state machine (no DB, no server-only) so it can be unit-checked with tsx.
 * Step "confirm": the callee has only heard a neutral greeting. ONLY a key press of 1 moves on, to the PIN prompt.
 * Step "pin": the 6-digit prescription PIN (checked in the route against the call's own approved revision). Only a
 *   valid PIN plays the approved audio; a language change asks for the same PIN again.
 * Step "menu": after the audio. 1 replay, 2 assistance, 3 choose a language.
 * Step "lang": 1 Hindi, 2 Marathi, then the PIN again.
 */
export type CallLang = "hi" | "mr";
export type CallStep = "confirm" | "pin" | "menu" | "lang";
export const MAX_MENU_ATTEMPTS = 3;
export const PIN_MAX_ATTEMPTS = 3;
/** Entries with fewer than 6 digits (dropped key tones, timeouts) are re-prompted this many times without using a PIN attempt. */
export const PIN_MAX_INCOMPLETE = 3;
export const isCallStep = (v: unknown): v is CallStep => v === "confirm" || v === "pin" || v === "menu" || v === "lang";

export const isLang = (v: unknown): v is CallLang => v === "hi" || v === "mr";
export const otherLang = (l: CallLang): CallLang => (l === "hi" ? "mr" : "hi");

/** Twilio AnsweredBy: machine_start | machine_end_beep | machine_end_silence | machine_end_other | fax | human | unknown. Only the first group and fax are treated as machines. */
export const isMachine = (answeredBy: string | null | undefined) => !!answeredBy && /^(machine|fax)/i.test(answeredBy);

export type Decision =
  | { kind: "no_response"; reason: "no_input" | "not_confirmed" }
  | { kind: "pin_prompt"; lang: CallLang; reason: "first" | "language" }
  | { kind: "language_menu"; retry: boolean }
  | { kind: "play"; lang: CallLang; event: "replay" }
  | { kind: "assistance" }
  | { kind: "reprompt" }
  | { kind: "goodbye"; reason: "no_input" | "too_many_invalid" };

/** Single-key steps only; the "pin" step is checked against the database in the route. */
export function decide(step: Exclude<CallStep, "pin">, digit: string | null | undefined, lang: CallLang, attempts: number): Decision {
  const d = digit?.trim() || null;
  if (step === "confirm") {
    if (d === "1") return { kind: "pin_prompt", lang, reason: "first" };
    return { kind: "no_response", reason: d ? "not_confirmed" : "no_input" };
  }
  if (step === "lang") {
    if (d === "1") return { kind: "pin_prompt", lang: "hi", reason: "language" };
    if (d === "2") return { kind: "pin_prompt", lang: "mr", reason: "language" };
    if (!d) return { kind: "goodbye", reason: "no_input" };
    return attempts + 1 >= MAX_MENU_ATTEMPTS ? { kind: "goodbye", reason: "too_many_invalid" } : { kind: "language_menu", retry: true };
  }
  if (d === "1") return { kind: "play", lang, event: "replay" };
  if (d === "2") return { kind: "assistance" };
  if (d === "3") return { kind: "language_menu", retry: false };
  if (!d) return { kind: "goodbye", reason: "no_input" };
  return attempts + 1 >= MAX_MENU_ATTEMPTS ? { kind: "goodbye", reason: "too_many_invalid" } : { kind: "reprompt" };
}

/**
 * The 6-digit code spoken instead of typed (Twilio SpeechResult). Understands numerals, Devanagari digits and digit
 * words in English, Hindi and Marathi (Devanagari or romanised). Returns the six digits, or null if not exactly six.
 */
const DIGIT_WORDS: Record<string, string> = {
  zero: "0", oh: "0", shunya: "0", shoonya: "0", "शून्य": "0", "सुन्न": "0", "जीरो": "0", "ज़ीरो": "0",
  one: "1", ek: "1", "एक": "1", "वन": "1",
  two: "2", do: "2", don: "2", "दो": "2", "दोन": "2", "टू": "2",
  three: "3", teen: "3", tin: "3", "तीन": "3", "थ्री": "3",
  four: "4", char: "4", chaar: "4", "चार": "4", "फोर": "4", "फ़ोर": "4",
  five: "5", paanch: "5", panch: "5", pach: "5", paach: "5", "पांच": "5", "पाँच": "5", "पाच": "5", "फाइव": "5",
  six: "6", chhe: "6", chhah: "6", che: "6", saha: "6", "छह": "6", "छः": "6", "छे": "6", "सहा": "6", "सिक्स": "6",
  seven: "7", saat: "7", sat: "7", "सात": "7", "सेवन": "7",
  eight: "8", aath: "8", aat: "8", "आठ": "8", "एट": "8",
  nine: "9", nau: "9", nav: "9", "नौ": "9", "नऊ": "9", "नाइन": "9",
};
export function parseSpokenPin(speech: string | null | undefined): string | null {
  if (typeof speech !== "string" || !speech.trim() || speech.length > 200) return null;
  const devanagariDigits = speech.normalize("NFC").replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d)));
  let out = "";
  for (const raw of devanagariDigits.toLowerCase().split(/[\s,.;:!?।\-]+/)) {
    if (!raw) continue;
    if (/^\d+$/.test(raw)) out += raw;
    else if (DIGIT_WORDS[raw] !== undefined) out += DIGIT_WORDS[raw];
  }
  return /^\d{6}$/.test(out) ? out : null;
}

/** A PIN is exactly six digits (Twilio sends them in Digits). Anything else is a failed attempt. */
export const parsePin = (digits: string | null | undefined): string | null => (typeof digits === "string" && /^\d{6}$/.test(digits.trim()) ? digits.trim() : null);

/** Which stages may still accept each step (stops a replayed/duplicated webhook from revealing audio out of order). */
// "pin" also accepts "confirmed" for the language change, which asks for the same PIN again.
export const STAGES_FOR_STEP: Record<CallStep, string[]> = { confirm: ["queued", "answered"], pin: ["queued", "answered", "confirmed"], menu: ["confirmed"], lang: ["confirmed"] };

/** Final Twilio call statuses that mean the callee never reached/confirmed. */
export const UNANSWERED_STATUSES = ["no-answer", "busy", "failed", "canceled"];
