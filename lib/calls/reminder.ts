/**
 * Pure reminder-call logic (no DB, no server-only) so it can be unit-checked with tsx.
 *
 * Flow: neutral greeting (the SAME press-1 gate as every other call; nothing health-related is said before a 1) ->
 * reminder prompt built ONLY from the approved name/dose of ONE dose event -> 1 taken, 2 not taken, 3 help.
 * An answered call, a press-1 on the gate or a hang-up NEVER marks a dose taken: only an explicit "1" on the dose question does.
 */
import type { CallLang } from "./flow";
import { xmlEscape } from "./twiml";

export type ReminderStep = "confirm" | "answer";
export const MAX_REMINDER_ATTEMPTS = 3;
export const REMINDER_STAGES: Record<ReminderStep, string[]> = { confirm: ["queued", "answered"], answer: ["confirmed"] };

/** dose_events.status values (documented in lib/doses.ts). Responses are only accepted while the dose is open. */
export const OPEN_DOSE_STATUSES = ["pending", "no_response"] as const;
export const isOpenDose = (status: string | null | undefined) => !!status && (OPEN_DOSE_STATUSES as readonly string[]).includes(status);

export type ReminderOutcome = "taken" | "not_taken" | "help";
export const DOSE_STATUS_FOR: Record<ReminderOutcome, string> = { taken: "reported_taken", not_taken: "reported_not_taken", help: "help_requested" };
export const EVENT_FOR: Record<ReminderOutcome, string> = { taken: "dose_reported_taken", not_taken: "dose_reported_not_taken", help: "assistance_requested" };

export type ReminderDecision =
  | { kind: "no_response"; reason: "no_input" | "not_confirmed" }
  | { kind: "remind" }
  | { kind: "report"; outcome: ReminderOutcome }
  | { kind: "reprompt" }
  | { kind: "goodbye"; reason: "no_input" | "too_many_invalid" };

export function decideReminder(step: ReminderStep, digit: string | null | undefined, attempts: number): ReminderDecision {
  const d = digit?.trim() || null;
  if (step === "confirm") return d === "1" ? { kind: "remind" } : { kind: "no_response", reason: d ? "not_confirmed" : "no_input" };
  if (d === "1") return { kind: "report", outcome: "taken" };
  if (d === "2") return { kind: "report", outcome: "not_taken" };
  if (d === "3") return { kind: "report", outcome: "help" };
  if (!d) return { kind: "goodbye", reason: "no_input" };
  return attempts + 1 >= MAX_REMINDER_ATTEMPTS ? { kind: "goodbye", reason: "too_many_invalid" } : { kind: "reprompt" };
}

/** dose id = `${revisionId}:${medicineId}:${i}`; the revision id is a UUID (no colon). */
export const revisionIdOfDose = (doseEventId: string) => doseEventId.split(":")[0] ?? "";

/** Strip control chars / markup-ish characters and cap the length: this text is spoken, so it must stay short and plain. */
export const cleanSpoken = (s: string | null | undefined, max = 60) => (s ?? "").replace(/[\u0000-\u001f<>&"']/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export interface ApprovedDoseText { name: string; dose: string | null }

const REMINDER_PHRASES = {
  hi: { intro: "आपकी दवा लेने का समय हो गया है।", options: "अगर आपने दवा ले ली है तो 1 दबाइए। अगर नहीं ली है तो 2 दबाइए। मदद के लिए 3 दबाइए।", retry: "माफ़ कीजिए, यह विकल्प सही नहीं था।", taken: "धन्यवाद। आपका जवाब दर्ज कर लिया गया है।", help: "धन्यवाद। आपका अनुरोध दर्ज कर लिया गया है। आपसे जल्द संपर्क किया जाएगा।" },
  mr: { intro: "तुमची औषध घेण्याची वेळ झाली आहे.", options: "औषध घेतले असल्यास 1 दाबा. घेतले नसल्यास 2 दाबा. मदतीसाठी 3 दाबा.", retry: "माफ करा, हा पर्याय बरोबर नव्हता.", taken: "धन्यवाद. तुमचे उत्तर नोंदवले आहे.", help: "धन्यवाद. तुमची विनंती नोंदवली आहे. लवकरच तुमच्याशी संपर्क साधला जाईल." },
} as const;

/** The only spoken text derived from health data: the approved medicine name and dose of this one dose event. */
export function reminderText(lang: CallLang, m: ApprovedDoseText): string {
  const p = REMINDER_PHRASES[lang];
  return [p.intro, cleanSpoken(m.name), cleanSpoken(m.dose), p.options].filter(Boolean).join(" ");
}
export const reminderRetryText = (lang: CallLang, m: ApprovedDoseText) => `${REMINDER_PHRASES[lang].retry} ${reminderText(lang, m)}`;
export const reminderAckText = (lang: CallLang, o: ReminderOutcome) => (o === "help" ? REMINDER_PHRASES[lang].help : REMINDER_PHRASES[lang].taken);

const wrap = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<Response>${inner}</Response>`;
const say = (t: string) => `<Say language="hi-IN">${xmlEscape(t)}</Say>`;
const redirect = (url: string) => `<Redirect method="POST">${xmlEscape(url)}</Redirect>`;
const gather = (action: string, inner: string) => `<Gather input="dtmf" numDigits="1" timeout="10" method="POST" action="${xmlEscape(action)}">${inner}</Gather>`;

export const reminderStepUrl = (base: string, key: string, step: ReminderStep, lang: CallLang) => `${base}/api/calls/remind-gather?k=${encodeURIComponent(key)}&step=${step}&l=${lang}`;
export const reminderPromptTwiml = (text: string, answerUrl: string) => wrap(`${gather(answerUrl, say(text))}${redirect(answerUrl)}`);
export const reminderAckTwiml = (text: string) => wrap(`${say(text)}<Hangup/>`);
