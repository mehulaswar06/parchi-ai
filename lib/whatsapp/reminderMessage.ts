import { makeReminderRef, type ButtonIntent } from "./security";

/**
 * WhatsApp dose-reminder message (pure). It names only the scheduled time: no medicine, dose or other clinical
 * text, so a message seen by someone else discloses nothing medical. Each reply button carries a signed reference
 * bound to one dose event and one intent; the webhook accepts it only from the patient's registered number, with
 * consent, for the current approved revision. Tapping a button is the patient's explicit statement; delivery or
 * reading the message never counts as a dose taken.
 */
const COPY = {
  hi: {
    body: (time: string) => `पर्ची रिमाइंडर: ${time} बजे की आपकी दवा का समय हो गया है। क्या आपने दवा ले ली?\n\nनीचे एक बटन दबाएँ।`,
    buttons: { TAKEN: "ले ली ✅", NOT_YET: "अभी नहीं", NEED_HELP: "मदद चाहिए" },
  },
  mr: {
    body: (time: string) => `पर्ची स्मरणपत्र: ${time} वाजताची तुमची औषधाची वेळ झाली आहे. तुम्ही औषध घेतले का?\n\nखालील एक बटण दाबा.`,
    buttons: { TAKEN: "घेतले ✅", NOT_YET: "अजून नाही", NEED_HELP: "मदत हवी" },
  },
} as const;

const INTENTS: ButtonIntent[] = ["TAKEN", "NOT_YET", "NEED_HELP"];

export function formatReminderTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });
}

export function buildReminderMessage(o: { doseEventId: string; scheduledAt: string; language: "hi" | "mr"; refSecret: string }) {
  const copy = COPY[o.language === "mr" ? "mr" : "hi"];
  return {
    body: copy.body(formatReminderTime(o.scheduledAt)),
    buttons: INTENTS.map((intent) => ({ id: makeReminderRef(o.doseEventId, intent, o.refSecret), title: copy.buttons[intent] })),
  };
}
