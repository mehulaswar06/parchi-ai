/**
 * Pure outbound-call state machine (no DB, no server-only) so it can be unit-checked with tsx.
 * Step "confirm": the callee has only heard a neutral greeting. ONLY a key press of 1 moves on to the approved audio.
 * Step "menu": after the audio. 1 replay, 2 assistance, 3 switch language.
 */
export type CallLang = "hi" | "mr";
export type CallStep = "confirm" | "menu";
export const MAX_MENU_ATTEMPTS = 3;

export const isLang = (v: unknown): v is CallLang => v === "hi" || v === "mr";
export const otherLang = (l: CallLang): CallLang => (l === "hi" ? "mr" : "hi");

/** Twilio AnsweredBy: machine_start | machine_end_beep | machine_end_silence | machine_end_other | fax | human | unknown. Only the first group and fax are treated as machines. */
export const isMachine = (answeredBy: string | null | undefined) => !!answeredBy && /^(machine|fax)/i.test(answeredBy);

export type Decision =
  | { kind: "no_response"; reason: "no_input" | "not_confirmed" }
  | { kind: "play"; lang: CallLang; event: "confirmed" | "replay" | "language_switch" }
  | { kind: "assistance" }
  | { kind: "reprompt" }
  | { kind: "goodbye"; reason: "no_input" | "too_many_invalid" };

export function decide(step: CallStep, digit: string | null | undefined, lang: CallLang, attempts: number): Decision {
  const d = digit?.trim() || null;
  if (step === "confirm") {
    if (d === "1") return { kind: "play", lang, event: "confirmed" };
    return { kind: "no_response", reason: d ? "not_confirmed" : "no_input" };
  }
  if (d === "1") return { kind: "play", lang, event: "replay" };
  if (d === "2") return { kind: "assistance" };
  if (d === "3") return { kind: "play", lang: otherLang(lang), event: "language_switch" };
  if (!d) return { kind: "goodbye", reason: "no_input" };
  return attempts + 1 >= MAX_MENU_ATTEMPTS ? { kind: "goodbye", reason: "too_many_invalid" } : { kind: "reprompt" };
}

/** Which stages may still accept each step (stops a replayed/duplicated webhook from revealing audio out of order). */
export const STAGES_FOR_STEP: Record<CallStep, string[]> = { confirm: ["queued", "answered"], menu: ["confirmed"] };

/** Final Twilio call statuses that mean the callee never reached/confirmed. */
export const UNANSWERED_STATUSES = ["no-answer", "busy", "failed", "canceled"];
