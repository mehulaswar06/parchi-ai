import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Pure helpers for the inbound "Parchi Suno" phone flow (no DB, no server-only: unit-checkable).
 * Nothing here ever receives or returns health data except the <Play> URL of already-approved audio.
 * Per-call state lives in the (Twilio-signed) webhook URL: lang, tries, and a signed grant after a correct code.
 */
export type Lang = "hi" | "mr";
export const MAX_TRIES = 3;
export const CODE_FAIL_LIMIT = 5; // failures per code hash per hour -> locked
export const CALLER_FAIL_LIMIT = 10; // failures per caller hash per hour -> refused
export const LOCK_WINDOW_MS = 60 * 60 * 1000;
export const GRANT_TTL_S = 20 * 60;

export const isLang = (v: unknown): v is Lang => v === "hi" || v === "mr";
export const parseCode = (digits: string | null | undefined): string | null => (typeof digits === "string" && /^\d{6}$/.test(digits) ? digits : null);

export const hashesEqual = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
/** Caller number -> HMAC (distinct domain), so events can be counted without storing the number. */
export const hashCaller = (from: string, secret: string) => createHmac("sha256", `caller:${secret}`).update(from).digest("hex");

export type CodeStatus = "ok" | "expired" | "revoked" | "not_found";
export function codeStatus(row: { expiresAt: Date | null; revokedAt: Date | null } | null | undefined, now = new Date()): CodeStatus {
  if (!row) return "not_found";
  if (row.revokedAt) return "revoked";
  if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) return "expired";
  return "ok";
}
export const isLocked = (codeFailures: number, callerFailures: number) => codeFailures >= CODE_FAIL_LIMIT || callerFailures >= CALLER_FAIL_LIMIT;

// ---- signed grant: proves "this call entered a valid code" so the menu can replay without re-entering it ----
export interface Grant { h: string; sid: string; exp: number }
const gsign = (body: string, secret: string) => createHmac("sha256", secret).update(`inbound.grant.v1.${body}`).digest("base64url");
export function signGrant(g: Omit<Grant, "exp">, secret: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...g, exp: Math.floor(now / 1000) + GRANT_TTL_S })).toString("base64url");
  return `${body}.${gsign(body, secret)}`;
}
export function verifyGrant(token: string | null | undefined, secret: string, sid: string, now = Date.now()): Grant | null {
  if (!token || token.length > 400) return null;
  const [b, s, extra] = token.split(".");
  if (!b || !s || extra !== undefined) return null;
  if (!hashesEqual(s, gsign(b, secret))) return null;
  try {
    const g = JSON.parse(Buffer.from(b, "base64url").toString("utf8")) as Partial<Grant>;
    if (typeof g.h !== "string" || typeof g.sid !== "string" || !Number.isFinite(g.exp) || g.sid !== sid || (g.exp as number) * 1000 < now) return null;
    return { h: g.h, sid: g.sid, exp: g.exp as number };
  } catch { return null; }
}

// ---- TwiML ----
export const esc = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
const wrap = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<Response>${inner}</Response>`;
const LOCALE: Record<Lang, string> = { hi: "hi-IN", mr: "mr-IN" };
const say = (t: string, l: Lang = "hi") => `<Say language="${LOCALE[l]}">${esc(t)}</Say>`;
/** Language unknown yet (before the patient's code is accepted): say it in both, Hindi then Marathi. */
export type SpeakLang = Lang | "both";
const sayIn = (p: { hi: string; mr: string }, l: SpeakLang) => (l === "both" ? say(p.hi, "hi") + say(p.mr, "mr") : say(p[l], l));

/** Fixed phrases only. None may contain a diagnosis, medicine, dose or patient detail. */
export const T = {
  areYouPatient: { hi: "क्या आप मरीज़ हैं? हाँ के लिए 1 दबाएँ। नहीं के लिए 2 दबाएँ।", mr: "तुम्ही रुग्ण आहात का? हो साठी 1 दाबा. नाही साठी 2 दाबा." },
  putPatientOn: { hi: "कृपया मरीज़ को फ़ोन दें। मरीज़ के फ़ोन पर आने के बाद 1 दबाएँ।", mr: "कृपया रुग्णाला फोन द्या. रुग्ण फोनवर आल्यावर 1 दाबा." },
  codePrompt: { hi: "कृपया अपना छह अंकों का कोड दबाएँ।", mr: "कृपया तुमचा सहा अंकी कोड दाबा." },
  retry: { hi: "यह कोड सही नहीं है। कृपया फिर से कोशिश करें।", mr: "हा कोड बरोबर नाही. कृपया पुन्हा प्रयत्न करा." },
  tooMany: { hi: "क्षमा करें, हम आपकी मदद नहीं कर सके। कृपया अपने डॉक्टर से संपर्क करें। धन्यवाद।", mr: "क्षमा करा, आम्ही मदत करू शकलो नाही. कृपया तुमच्या डॉक्टरांशी संपर्क साधा. धन्यवाद." },
  expired: { hi: "यह कोड समाप्त हो चुका है। कृपया नया कोड पाने के लिए अपने डॉक्टर से संपर्क करें। धन्यवाद।", mr: "हा कोड कालबाह्य झाला आहे. नवीन कोडसाठी कृपया तुमच्या डॉक्टरांशी संपर्क साधा. धन्यवाद." },
  revoked: { hi: "यह कोड अब मान्य नहीं है। कृपया अपने डॉक्टर से नया कोड लें। धन्यवाद।", mr: "हा कोड आता वैध नाही. कृपया तुमच्या डॉक्टरांकडून नवीन कोड घ्या. धन्यवाद." },
  locked: { hi: "यह सेवा अभी उपलब्ध नहीं है। कृपया बाद में कोशिश करें या अपने डॉक्टर से संपर्क करें। धन्यवाद।", mr: "ही सेवा सध्या उपलब्ध नाही. कृपया नंतर प्रयत्न करा किंवा तुमच्या डॉक्टरांशी संपर्क साधा. धन्यवाद." },
  unavailable: { hi: "क्षमा करें, यह सेवा अभी उपलब्ध नहीं है। कृपया अपने डॉक्टर से संपर्क करें। धन्यवाद।", mr: "क्षमा करा, ही सेवा सध्या उपलब्ध नाही. कृपया तुमच्या डॉक्टरांशी संपर्क साधा. धन्यवाद." },
  postMenu: { hi: "दोबारा सुनने के लिए 1 दबाएँ। मदद के लिए 2 दबाएँ।", mr: "पुन्हा ऐकण्यासाठी 1 दाबा. मदतीसाठी 2 दाबा." },
  help: { hi: "आपका अनुरोध दर्ज कर लिया गया है। आपके डॉक्टर का कार्यालय आपसे संपर्क करेगा। धन्यवाद।", mr: "तुमची विनंती नोंदवली आहे. तुमच्या डॉक्टरांचे कार्यालय तुमच्याशी संपर्क साधेल. धन्यवाद." },
  bye: { hi: "धन्यवाद।", mr: "धन्यवाद." },
} as const;

const gather = (action: string, inner: string, num: number, extra = "") =>
  `<Gather input="dtmf" numDigits="${num}" timeout="${num > 1 ? 10 : 8}" finishOnKey="" method="POST" action="${esc(action)}"${extra}>${inner}</Gather>`;

/** Step 1: bilingual "Are you the patient?" (1 = yes, 2 = no). No language is known yet. */
export const patientConfirmTwiml = (action: string) => wrap(gather(action, sayIn(T.areYouPatient, "both"), 1) + sayIn(T.bye, "both") + "<Hangup/>");
/** Caller is not the patient: ask them to hand over the phone, then 1 when the patient is on. */
export const putPatientOnTwiml = (action: string) => wrap(gather(action, sayIn(T.putPatientOn, "both"), 1) + sayIn(T.bye, "both") + "<Hangup/>");
/** Code prompt, still bilingual: the patient's own language comes from their record once the code is accepted. */
export function codePromptTwiml(action: string, retry = false) {
  return wrap(gather(action, (retry ? sayIn(T.retry, "both") : "") + sayIn(T.codePrompt, "both"), 6) + sayIn(T.bye, "both") + "<Hangup/>");
}
/** Terminal message + hang up. key is one of the fixed failure phrases: never health text. */
export const endTwiml = (key: "tooMany" | "expired" | "revoked" | "locked" | "unavailable" | "help", lang: SpeakLang) => wrap(`${sayIn(T[key], lang)}<Hangup/>`);
/** Approved audio (in the patient's default language) then the 1/2 menu. playUrl is a signed-token URL of approved audio. */
export function playTwiml(playUrl: string, menuAction: string, lang: Lang) {
  return wrap(`<Play>${esc(playUrl)}</Play>` + gather(menuAction, say(T.postMenu[lang], lang), 1) + say(T.bye[lang], lang) + "<Hangup/>");
}
