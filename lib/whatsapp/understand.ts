import { classifyReply, type ReplyIntent } from "../responses/intent";

/**
 * What a patient's free WhatsApp message (typed, or a transcribed voice note) is asking for. Pure rules first; the
 * assistant asks the AI only when these rules return null. Nothing here gives medical content: the replies come only
 * from the doctor-approved prescription or from fixed phrases.
 */
export type AssistantIntent = "taken" | "not_taken" | "need_help" | "prescription" | "greeting" | "stop" | "medical_question" | "other";
export const ASSISTANT_INTENTS: AssistantIntent[] = ["taken", "not_taken", "need_help", "prescription", "greeting", "stop", "medical_question", "other"];

/** The dose-response intent recorded for an understood message (UNKNOWN is never stored as a response). */
export const toReplyIntent = (i: AssistantIntent): ReplyIntent => (i === "taken" ? "TAKEN" : i === "not_taken" ? "NOT_YET" : i === "need_help" ? "NEED_HELP" : "UNKNOWN");

const STOP = /^\s*(stop|unsubscribe|band\s*karo|mat\s*bhejo|बंद\s*करो|मत\s*भेजो|बंद\s*करा)\s*[.!]*\s*$/i;
const GREETING = /^\s*(hi+|hii+|hello|helo|hey|namaste|namaskar|namaskaar|good\s*(morning|evening|afternoon)|नमस्ते|नमस्कार|हाय|हेलो|राम\s*राम)\s*(ji|जी)?\s*[.!🙏👋]*\s*$/iu;
const RX_WORD = /(dawa|dawai|dawaai|davai|davaa|dava|medicine|medicines|tablet|tablets|goli|goliyan|prescription|parchi|parchee|दवा|दवाई|दवाइयाँ|दवाइयां|गोली|गोलियाँ|पर्ची|औषध|औषधे|गोळी|गोळ्या)/i;
const RX_ASK = /(batao|bataiye|bataye|bata\s*do|sunao|sunaiye|suna\s*do|bhejo|bhej\s*do|send|kaise|kab|kitni|kitna|kya\s+(hai|hain|likha)|dobara|phir\s*se|repeat|again|chahiye|likhi|likha|likhee|di\s+hai|what|which|लिखी|लिखा|दी\s*है|बताओ|बताइए|बताइये|बता\s*दो|सुनाओ|सुनाइए|सुना\s*दो|भेजो|भेज\s*दो|कैसे|कब|कितनी|क्या\s*(है|हैं|लिखा)|दोबारा|फिर\s*से|चाहिए|सांगा|सांगा\s*ना|पाठवा|कशी|केव्हा|किती|पुन्हा)/i;
const RX_ONLY = /^\s*(dawa|dawai|davai|medicine|prescription|parchi|दवा|दवाई|पर्ची|औषध|औषधे|मेरी\s*दवा|मेरी\s*दवाई|माझी\s*औषधे)\s*[?.!]*\s*$/i;

/**
 * Deterministic understanding of clear messages. Returns null when unsure (the caller may then ask the AI).
 * Dose reports reuse the shared conservative classifier, so "abhi nahi li" is never "taken".
 */
export function ruleIntent(text: string | null | undefined): AssistantIntent | null {
  const t = (text ?? "").normalize("NFC").trim();
  if (!t) return "other";
  if (t.length > 500) return null;
  if (STOP.test(t)) return "stop";
  if (/^\s*1\s*$/.test(t)) return "taken"; // the WhatsApp text footer offers 1 = taken, 2 = help
  if (/^\s*2\s*$/.test(t)) return "need_help";
  const dose = classifyReply(t);
  if (dose === "TAKEN") return "taken";
  if (dose === "NOT_YET") return "not_taken";
  // Asking to hear or see the prescription wins over the help word "doctor" ("doctor ne kya dawa likhi?").
  if (RX_ONLY.test(t) || (RX_WORD.test(t) && RX_ASK.test(t))) return "prescription";
  if (dose === "NEED_HELP") return "need_help";
  if (GREETING.test(t)) return "greeting";
  return null;
}

/** Instructions for the AI classifier (it only labels the message; it never writes the reply). */
export const AI_INTENT_SYSTEM = `You label one WhatsApp message that a patient sent to their clinic's prescription assistant. The message may be in Hindi, Marathi, English, or a mix, typed or transcribed from a voice note. Return only the single best label:
- taken: the patient says they have taken their medicine dose.
- not_taken: the patient says they have not taken it yet, missed it, or will take it later.
- need_help: the patient asks for help, a callback or the doctor, or reports a problem, symptom or side effect.
- prescription: the patient asks what their medicines are, how or when to take them, or asks to hear or get their prescription again.
- greeting: only a greeting or thanks.
- stop: the patient wants no more messages.
- medical_question: the patient asks for medical advice beyond their existing prescription (a new medicine, a diagnosis, changing a dose, whether something is safe).
- other: anything else.
Never answer the message and never add advice. If unsure between taken and anything else, do not choose taken.`;

export const AI_INTENT_SCHEMA = {
  type: "object",
  properties: { intent: { type: "string", enum: ASSISTANT_INTENTS } },
  required: ["intent"],
};
