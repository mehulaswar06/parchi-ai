/**
 * Emergency keyword detection (pure, no DB, no server-only). This is deliberately NOT a symptom checker:
 * it only notices that the patient SAID one of a fixed list of emergency phrases, marks the case urgent for the doctor,
 * and supplies the one fixed instruction for the patient: call 108 or 112. Parchi never judges, grades, diagnoses or
 * reassures. Negation is not interpreted ("no chest pain" still matches): a false urgent flag is cheap, a miss is not.
 */
export interface EmergencyHit { id: string; label: string }

export const EMERGENCY_NUMBERS = "108 / 112";
export const EMERGENCY_INSTRUCTION = {
  en: "If this is an emergency, call 108 or 112 now.",
  hi: "यह आपातकालीन स्थिति हो तो तुरंत 108 या 112 पर कॉल करें।",
} as const;

const RULES: { id: string; label: string; re: RegExp }[] = [
  { id: "chest_pain", label: "chest pain", re: /chest\s*(pain|tightness|pressure)|pain\s+in\s+(my\s+)?chest|seene?\s*(mein|me|mai)\s*dard|seene\s*(ka|mein)\s*(dard|jakdan)|सीने\s*(में|मे)\s*(दर्द|जकड़न|भारीपन)|छाती\s*(में|मे)\s*(दुखत|दर्द)|छातीत\s*(दुख|वेदना)/i },
  { id: "breathlessness", label: "breathlessness", re: /breathless|short(ness)?\s+of\s+breath|(can'?t|cannot|unable\s+to|difficulty|trouble)\s+(to\s+)?breath|hard\s+to\s+breathe|saans?\s*(lene\s*)?(mein|me)?\s*(takl[ei]f|dikkat|phool)|dam\s*(phool|ghut)|सांस\s*(लेने\s*(में|मे)\s*)?(तकलीफ|दिक्कत|फूल)|साँस\s*(लेने\s*(में|मे)\s*)?(तकलीफ|दिक्कत|फूल)|दम\s*(फूल|घुट)|श्वास\s*घेण्यास\s*त्रास|धाप\s*लागत/i },
  { id: "fainting", label: "fainting or unconscious", re: /faint(ed|ing)?\b|unconscious|passed\s+out|blacked\s+out|behosh|बेहोश|बेशुद्ध|चक्कर\s*(आकर|खाकर)\s*गिर/i },
  { id: "seizure", label: "seizure", re: /seizure|convulsion|\bfits?\b|\bdaura\b|दौरा|झटके|आकडी|फिट\s*आ/i },
  { id: "severe_bleeding", label: "severe bleeding", re: /(severe|heavy|a\s+lot\s+of|non[- ]?stop)\s+bleeding|bleeding\s+(a\s+lot|heavily|won'?t\s+stop)|vomit(ing)?\s+blood|coughing\s+(up\s+)?blood|bahut\s+khoon|khoon\s+(ki\s+ulti|nahi\s+ruk)|बहुत\s*खून|खून\s*(की\s*उल्टी|नहीं\s*रुक)|रक्तस्राव|रक्ताची\s*उलटी/i },
  { id: "stroke_signs", label: "stroke signs", re: /\bstroke\b|face\s+droop|slurred\s+speech|sudden(ly)?\s+(weak|numb)|लकवा|पक्षाघात|मुँह\s*टेढ़ा|मुंह\s*टेढ़ा|अर्धांगवायू/i },
  { id: "overdose", label: "overdose or poisoning", re: /over\s*dose|poison(ed|ing)?|took\s+(too\s+many|extra)\s+(pills|tablets)|zeher|ज़हर|जहर|विष\s*प्राशन|जास्त\s*गोळ्या/i },
];

/** Emergency phrases found in `text` (one hit per category, stable order). Empty when none. */
export function detectEmergency(text: string | null | undefined): EmergencyHit[] {
  if (!text) return [];
  const t = text.normalize("NFC");
  return RULES.filter((r) => r.re.test(t)).map(({ id, label }) => ({ id, label }));
}
