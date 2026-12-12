import type { CallLang, CallStep } from "./flow";

export const xmlEscape = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
const wrap = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<Response>${inner}</Response>`;
export const xml = (body: string) => new Response(body, { headers: { "content-type": "text/xml; charset=utf-8", "cache-control": "no-store" } });

/**
 * Everything the call can say OUTSIDE the approved audio. Nothing here may mention health, medicines, a doctor,
 * a prescription or the patient's name: the greeting is heard by whoever (or whatever voicemail) picks up.
 */
export const PHRASES = {
  greeting_hi: "नमस्ते। यह एक स्वचालित कॉल है। अगर आप इस नंबर के व्यक्ति हैं, या उनकी देखभाल करने वाले हैं, तो आगे बढ़ने के लिए 1 दबाइए।",
  greeting_en: "Hello. This is an automated call. If you are the person at this number, or their caregiver, press 1 to continue.",
  menu_hi: "दोबारा सुनने के लिए 1 दबाइए। सहायता के लिए 2 दबाइए। भाषा बदलने के लिए 3 दबाइए।",
  menu_mr: "पुन्हा ऐकण्यासाठी 1 दाबा. मदतीसाठी 2 दाबा. भाषा बदलण्यासाठी 3 दाबा.",
  retry_hi: "माफ़ कीजिए, यह विकल्प सही नहीं था।",
  assistance_hi: "धन्यवाद। आपका अनुरोध दर्ज कर लिया गया है। आपसे जल्द संपर्क किया जाएगा।",
  unavailable_hi: "माफ़ कीजिए, यह संदेश अभी उपलब्ध नहीं है। धन्यवाद।",
  goodbye_hi: "धन्यवाद। नमस्ते।",
} as const;

const say = (t: string, language = "hi-IN") => `<Say language="${language}">${xmlEscape(t)}</Say>`;
const redirect = (url: string) => `<Redirect method="POST">${xmlEscape(url)}</Redirect>`;
const gather = (action: string, inner: string, timeout = 8) => `<Gather input="dtmf" numDigits="1" timeout="${timeout}" method="POST" action="${xmlEscape(action)}">${inner}</Gather>`;

/** Builds `${base}/api/calls/gather?k=..&step=..&l=..` (the query is covered by Twilio's request signature). */
export function stepUrl(base: string, key: string, step: CallStep, lang: CallLang) {
  return `${base}/api/calls/gather?k=${encodeURIComponent(key)}&step=${step}&l=${lang}`;
}

/** Neutral greeting. Falls through to the same URL with no digit, which the state machine treats as no_response. */
export const greetingTwiml = (confirmUrl: string) =>
  wrap(`<Pause length="1"/>${gather(confirmUrl, say(PHRASES.greeting_hi) + say(PHRASES.greeting_en, "en-IN"), 10)}${redirect(confirmUrl)}`);

const menuSay = (lang: CallLang) => say(lang === "mr" ? PHRASES.menu_mr : PHRASES.menu_hi);

/** Approved audio (signed-token URL) then the menu. Only ever built after a confirmed key press. */
export const audioMenuTwiml = (audioUrl: string, menuUrl: string, lang: CallLang) =>
  wrap(`<Play>${xmlEscape(audioUrl)}</Play>${gather(menuUrl, menuSay(lang), 10)}${redirect(menuUrl)}`);

export const menuRetryTwiml = (menuUrl: string, lang: CallLang) =>
  wrap(`${gather(menuUrl, say(PHRASES.retry_hi) + menuSay(lang), 10)}${redirect(menuUrl)}`);

export const assistanceTwiml = () => wrap(`${say(PHRASES.assistance_hi)}<Hangup/>`);
export const unavailableTwiml = () => wrap(`${say(PHRASES.unavailable_hi)}<Hangup/>`);
export const goodbyeTwiml = () => wrap(`${say(PHRASES.goodbye_hi)}<Hangup/>`);
/** Unanswered / not confirmed / voicemail: say and play nothing. */
export const silentHangupTwiml = () => wrap("<Hangup/>");
