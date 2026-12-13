import { createHash } from "node:crypto";
import type { CallLang, CallStep } from "./flow";
import { PROMPT_AUDIO } from "./promptAudio.generated";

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
  pin_hi: "कृपया अपना 6 अंकों का कोड बोलिए, या धीरे-धीरे एक-एक अंक दबाइए।",
  pin_mr: "कृपया तुमचा 6 अंकी कोड सांगा, किंवा हळूहळू एकेक अंक दाबा.",
  pin_incomplete_hi: "कोड पूरा नहीं मिला। कृपया 6 अंक साफ़-साफ़ बोलिए, या धीरे-धीरे दबाइए।",
  pin_incomplete_mr: "कोड पूर्ण मिळाला नाही. कृपया 6 अंक स्पष्ट सांगा, किंवा हळूहळू दाबा.",
  pin_retry_hi: "यह कोड सही नहीं है। कृपया फिर से बोलिए या दबाइए।",
  pin_retry_mr: "हा कोड बरोबर नाही. कृपया पुन्हा सांगा किंवा दाबा.",
  pin_language_hi: "हिंदी में सुनने के लिए कृपया अपना वही 6 अंकों का कोड फिर से डालिए।",
  pin_language_mr: "मराठीत ऐकण्यासाठी कृपया तुमचा तोच 6 अंकी कोड पुन्हा टाका.",
  pin_failed_hi: "माफ़ कीजिए, कोड की पुष्टि नहीं हो सकी। धन्यवाद।",
  pin_failed_mr: "माफ करा, कोडची पुष्टी होऊ शकली नाही. धन्यवाद.",
  language_menu_hi: "हिंदी के लिए 1 दबाइए।",
  language_menu_mr: "मराठीसाठी 2 दाबा.",
  menu_hi: "दोबारा सुनने के लिए 1 दबाइए। सहायता के लिए 2 दबाइए। भाषा बदलने के लिए 3 दबाइए।",
  menu_mr: "पुन्हा ऐकण्यासाठी 1 दाबा. मदतीसाठी 2 दाबा. भाषा बदलण्यासाठी 3 दाबा.",
  retry_hi: "माफ़ कीजिए, यह विकल्प सही नहीं था।",
  retry_mr: "माफ करा, हा पर्याय बरोबर नव्हता.",
  assistance_hi: "धन्यवाद। आपका अनुरोध दर्ज कर लिया गया है। आपसे जल्द संपर्क किया जाएगा।",
  assistance_mr: "धन्यवाद. तुमची विनंती नोंदवली आहे. लवकरच तुमच्याशी संपर्क साधला जाईल.",
  unavailable_hi: "माफ़ कीजिए, यह संदेश अभी उपलब्ध नहीं है। धन्यवाद।",
  unavailable_mr: "माफ करा, हा संदेश सध्या उपलब्ध नाही. धन्यवाद.",
  goodbye_hi: "धन्यवाद। नमस्ते।",
  goodbye_mr: "धन्यवाद. नमस्कार.",
} as const;
export type PhraseKey = keyof typeof PHRASES;

/** Which ElevenLabs voice/language speaks each phrase: "_mr" Marathi voice, "_en" English with the Hindi voice, else Hindi. */
export const phraseVoice = (k: PhraseKey): { voice: CallLang; languageCode: "hi" | "mr" | "en"; twilioLanguage: string } =>
  k.endsWith("_mr") ? { voice: "mr", languageCode: "mr", twilioLanguage: "hi-IN" }
    : k.endsWith("_en") ? { voice: "hi", languageCode: "en", twilioLanguage: "en-IN" }
    : { voice: "hi", languageCode: "hi", twilioLanguage: "hi-IN" };

/** Fingerprint of a phrase's text + voice language; a recording is used only while it still matches. */
export const phraseSha = (k: PhraseKey) => createHash("sha256").update(`${phraseVoice(k).languageCode}|${PHRASES[k]}`).digest("hex").slice(0, 16);

const say = (t: string, language = "hi-IN") => `<Say language="${language}">${xmlEscape(t)}</Say>`;
/**
 * Speaks a fixed phrase with its pre-generated ElevenLabs recording (public/call-prompts, built by
 * scripts/generate-call-prompts.ts) when one exists for the CURRENT text and a public HTTPS base URL is set; otherwise
 * Twilio <Say>. PARCHI_CALL_PROMPT_AUDIO=false forces <Say>.
 */
export function speak(k: PhraseKey, env: Record<string, string | undefined> = process.env) {
  const entry = PROMPT_AUDIO[k];
  const base = (env.PARCHI_PUBLIC_BASE_URL?.trim() ?? "").replace(/\/+$/, "");
  if (entry && entry.sha === phraseSha(k) && env.PARCHI_CALL_PROMPT_AUDIO !== "false" && /^https:\/\//.test(base)) return `<Play>${xmlEscape(`${base}/call-prompts/${entry.file}`)}</Play>`;
  return say(PHRASES[k], phraseVoice(k).twilioLanguage);
}
const byLang = <B extends string>(base: B, lang: CallLang) => `${base}_${lang === "mr" ? "mr" : "hi"}` as PhraseKey;
const redirect = (url: string) => `<Redirect method="POST">${xmlEscape(url)}</Redirect>`;
const gather = (action: string, inner: string, timeout = 8, numDigits = 1) => `<Gather input="dtmf" numDigits="${numDigits}" timeout="${timeout}" method="POST" action="${xmlEscape(action)}">${inner}</Gather>`;

/** Builds `${base}/api/calls/gather?k=..&step=..&l=..` (the query is covered by Twilio's request signature). */
export function stepUrl(base: string, key: string, step: CallStep, lang: CallLang) {
  return `${base}/api/calls/gather?k=${encodeURIComponent(key)}&step=${step}&l=${lang}`;
}

/** Neutral greeting. Falls through to the same URL with no digit, which the state machine treats as no_response. */
export const greetingTwiml = (confirmUrl: string) =>
  wrap(`<Pause length="1"/>${gather(confirmUrl, speak("greeting_hi") + speak("greeting_en"), 10)}${redirect(confirmUrl)}`);

/** 6-digit PIN prompt (no health words). Falls through to the same URL with no digits, which counts as an incomplete entry. */
/** Spoken digits the recogniser should expect (Hindi, Marathi and English). */
const PIN_HINTS = "0,1,2,3,4,5,6,7,8,9,शून्य,एक,दो,दोन,तीन,चार,पांच,पाच,छह,सहा,सात,आठ,नौ,नऊ,zero,one,two,three,four,five,six,seven,eight,nine";
/** The code can be pressed OR spoken: Twilio posts Digits (keypad) or SpeechResult (voice). */
const pinGather = (action: string, inner: string) =>
  `<Gather input="dtmf speech" numDigits="6" timeout="15" speechTimeout="auto" language="hi-IN" hints="${xmlEscape(PIN_HINTS)}" method="POST" action="${xmlEscape(action)}">${inner}</Gather>`;

export function pinPromptTwiml(pinUrl: string, lang: CallLang, reason: "first" | "retry" | "incomplete" | "language") {
  const k = byLang(reason === "first" ? "pin" : reason === "retry" ? "pin_retry" : reason === "incomplete" ? "pin_incomplete" : "pin_language", lang);
  return wrap(`${pinGather(pinUrl, speak(k))}${redirect(pinUrl)}`);
}
export const pinFailedTwiml = (lang: CallLang = "hi") => wrap(`${speak(byLang("pin_failed", lang))}<Hangup/>`);

/** After the audio, menu option 3: choose Hindi or Marathi (the same PIN is asked for again before playing). */
export const languageMenuTwiml = (langUrl: string, retry: boolean, lang: CallLang = "hi") =>
  wrap(`${gather(langUrl, (retry ? speak(byLang("retry", lang)) : "") + speak("language_menu_hi") + speak("language_menu_mr"), 10)}${redirect(langUrl)}`);

/** Approved audio (signed-token URL) then the menu. Only ever built after a verified PIN. */
export const audioMenuTwiml = (audioUrl: string, menuUrl: string, lang: CallLang) =>
  wrap(`<Play>${xmlEscape(audioUrl)}</Play>${gather(menuUrl, speak(byLang("menu", lang)), 10)}${redirect(menuUrl)}`);

export const menuRetryTwiml = (menuUrl: string, lang: CallLang) =>
  wrap(`${gather(menuUrl, speak(byLang("retry", lang)) + speak(byLang("menu", lang)), 10)}${redirect(menuUrl)}`);

export const assistanceTwiml = (lang: CallLang = "hi") => wrap(`${speak(byLang("assistance", lang))}<Hangup/>`);
export const unavailableTwiml = (lang: CallLang = "hi") => wrap(`${speak(byLang("unavailable", lang))}<Hangup/>`);
export const goodbyeTwiml = (lang: CallLang = "hi") => wrap(`${speak(byLang("goodbye", lang))}<Hangup/>`);
/** Unanswered / not confirmed / voicemail: say and play nothing. */
export const silentHangupTwiml = () => wrap("<Hangup/>");
