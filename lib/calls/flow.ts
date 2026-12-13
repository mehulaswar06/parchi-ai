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

/** A PIN is exactly six digits (Twilio sends them in Digits). Anything else is a failed attempt. */
export const parsePin = (digits: string | null | undefined): string | null => (typeof digits === "string" && /^\d{6}$/.test(digits.trim()) ? digits.trim() : null);

/** Which stages may still accept each step (stops a replayed/duplicated webhook from revealing audio out of order). */
// "pin" also accepts "confirmed" for the language change, which asks for the same PIN again.
export const STAGES_FOR_STEP: Record<CallStep, string[]> = { confirm: ["queued", "answered"], pin: ["queued", "answered", "confirmed"], menu: ["confirmed"], lang: ["confirmed"] };

/** Final Twilio call statuses that mean the callee never reached/confirmed. */
export const UNANSWERED_STATUSES = ["no-answer", "busy", "failed", "canceled"];
