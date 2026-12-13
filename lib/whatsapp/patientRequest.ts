/**
 * Patient-initiated WhatsApp requests (parchi-ai-jqr): "send my prescription" and language choice. Pure + dependency-injected
 * (no DB, no network, no server-only) so scripts/patient-request-check.ts runs it with fakes.
 *
 * Release rule (shared with Bolna calls via lib/access/verify.ts): patient data is sent ONLY after verifyAccess passes. The
 * patient's own registered number may ask without a PIN; a caregiver needs their registered number AND the PIN; an unknown
 * number gets a generic "send your PIN" prompt and, whatever it types, a generic refusal: no patient data, no hint whether
 * the PIN or the number was the problem. Every verified or refused request is logged in access_events (activity feed).
 */
import { LANGUAGES, LANGUAGE_CODES, isLanguage, type Language } from "../languages";
import { verifyAccess, tail10, type VerifyDeps } from "../access/verify";
import { hashCaller } from "../inbound/flow";
import type { InboundMessage } from "./envelope";
import { languageChooserPayload, parseRequestId, signLangGrant, textPayload, verifyLangGrant } from "./interactive";

export type PatientRequest =
  | { kind: "send"; pin: string | null }
  | { kind: "language_menu"; pin: string | null }
  | { kind: "language"; lang: Language; grant: string | null; pin: string | null };

const norm = (s: string) => s.normalize("NFC").trim().toLowerCase().replace(/[.!?।\s]+$/g, "");
const PIN_RE = /(?<!\d)(\d{6})(?!\d)/;
const SEND_WORDS = ["prescription", "prescripton", "rx", "पर्ची", "पर्चा", "प्रिस्क्रिप्शन", "प्रिस्क्रीप्शन", "चिठ्ठी"];
const LANGUAGE_WORDS = ["language", "bhasha", "भाषा"];

/** Which patient request (if any) this inbound message is. Null = not ours: the existing reminder-reply flow handles it. */
export function classifyPatientRequest(m: InboundMessage): PatientRequest | null {
  if (m.kind === "button") {
    const tap = parseRequestId(m.payload);
    if (!tap) return null;
    if (tap.kind === "send") return { kind: "send", pin: null };
    return isLanguage(tap.lang) ? { kind: "language", lang: tap.lang, grant: tap.grant, pin: null } : null;
  }
  if (m.kind !== "text" || m.text.length > 200) return null;
  const t = norm(m.text);
  const pin = PIN_RE.exec(t)?.[1] ?? null;
  const lang = LANGUAGE_CODES.find((l) => t === norm(LANGUAGES[l].name) || t === norm(LANGUAGES[l].nativeName));
  if (lang) return { kind: "language", lang, grant: null, pin: null };
  if (LANGUAGE_WORDS.some((w) => t.includes(w))) return { kind: "language_menu", pin };
  if (SEND_WORDS.some((w) => t.includes(w))) return { kind: "send", pin };
  if (pin && t.replace(PIN_RE, "").replace(/[\s:#-]|pin|code|कोड|पिन/g, "") === "") return { kind: "send", pin }; // a bare PIN
  return null;
}

/** Fixed, health-free replies (English + Hindi + Marathi, the enabled languages). */
export const REPLY = {
  pinPrompt: "To receive your prescription, please reply with the 6-digit PIN your doctor gave you.\nअपनी पर्ची पाने के लिए डॉक्टर द्वारा दिया गया 6 अंकों का पिन भेजें।\nतुमची चिठ्ठी मिळवण्यासाठी डॉक्टरांनी दिलेला 6 अंकी पिन पाठवा.",
  refused: "We could not verify this request, so nothing was sent. Please contact your doctor's clinic.\nहम इस अनुरोध की पुष्टि नहीं कर सके, इसलिए कुछ नहीं भेजा गया। कृपया अपने डॉक्टर के क्लिनिक से संपर्क करें।\nआम्ही ही विनंती तपासू शकलो नाही, म्हणून काहीही पाठवले नाही. कृपया तुमच्या डॉक्टरांच्या क्लिनिकशी संपर्क साधा.",
  unavailable: "Sorry, we could not send that right now. Please contact your doctor's clinic.\nक्षमा करें, अभी यह नहीं भेजा जा सका। कृपया अपने डॉक्टर के क्लिनिक से संपर्क करें।\nक्षमा करा, आत्ता हे पाठवता आले नाही. कृपया तुमच्या डॉक्टरांच्या क्लिनिकशी संपर्क साधा.",
} as const;

export interface Delivery {
  /** Language of the text and clip (the requested one, else the patient's own). */
  language: Language;
  /** Message text built from the stored script lines of the live revision. */
  text: string;
  /** Lazily cache-or-generates the approved voice clip (may synthesize), so the text goes out first. Null when audio is not available. */
  clip(): Promise<{ data: Buffer; mimeType: string } | null>;
}

export interface RequestDeps extends VerifyDeps {
  /** True if any access_events row already exists for this session id (a Meta retry). */
  sessionSeen(sessionId: string): Promise<boolean>;
  /** Null when the revision is no longer the live confirmed one. */
  loadDelivery(v: { patientId: string; prescriptionId: string; revisionId: string; language: Language | null }): Promise<Delivery | null>;
  sendPayload(payload: Record<string, unknown>): Promise<unknown>;
  sendVoice(to: string, clip: { data: Buffer; mimeType: string }, filename: string): Promise<unknown>;
  /** Outbound guard (the app's WhatsApp allow-list). False = never send to this number. */
  canSendTo(number: string): boolean;
}

export type RequestOutcome = "duplicate" | "pin_requested" | "refused" | "delivered" | "text_only" | "menu_sent" | "failed";

export async function handlePatientRequest(
  d: RequestDeps,
  msg: { id: string; from: string },
  req: PatientRequest,
  opts: { defer?: (fn: () => Promise<void>) => void } = {},
): Promise<RequestOutcome> {
  const sessionId = `wa_in_${msg.id}`;
  if (await d.sessionSeen(sessionId)) return "duplicate";
  const language = req.kind === "language" ? req.lang : null;
  // The first event doubles as the idempotency marker; it carries no patient link (the sender is not verified yet).
  await d.recordAccessEvent({ callSid: sessionId, type: "wa_request", language });
  let outcome: RequestOutcome = "failed";
  const run = async () => { outcome = await fulfil(d, sessionId, msg.from, req); };
  if (opts.defer) { opts.defer(() => run().catch(() => undefined)); return "delivered"; } // outcome is observable only through the activity feed
  await run();
  return outcome;
}

async function fulfil(d: RequestDeps, sessionId: string, from: string, req: PatientRequest): Promise<RequestOutcome> {
  const to = from.replace(/\D/g, "");
  const reply = (body: string) => (d.canSendTo(to) ? d.sendPayload(textPayload(to, body)) : Promise.resolve());
  const callerHash = hashCaller(tail10(from) || "unknown", d.callerSecret);
  const grantedCodeHash = req.kind === "language" ? verifyLangGrant(req.grant, callerHash, d.callerSecret, d.now?.getTime()) : null;

  const v = await verifyAccess(d, { channel: "whatsapp", sessionId, number: from, pin: req.pin, grantedCodeHash, patientNumberSufficient: true, requirePatientConsent: true, language: req.kind === "language" ? req.lang : null });
  if (!v.ok) {
    if (v.reason === "pin_required") { await d.recordAccessEvent({ callSid: sessionId, type: "wa_pin_requested", callerHash: v.callerHash }); await reply(REPLY.pinPrompt).catch(() => undefined); return "pin_requested"; }
    await d.recordAccessEvent({ callSid: sessionId, type: "wa_request_denied", callerHash: v.callerHash });
    await reply(REPLY.refused).catch(() => undefined); // identical for every denial reason: no hint about which check failed
    return "refused";
  }

  const ev = (type: string, more: { language?: Language; codeHash?: string } = {}) => d.recordAccessEvent({ callSid: sessionId, type, callerHash, revisionId: v.revisionId, ...more });
  await ev(v.via === "caregiver" ? "wa_request_verified_caregiver" : "wa_request_verified");
  if (!d.canSendTo(to)) { await ev("wa_request_denied"); return "refused"; }
  const grant = v.codeHash ? signLangGrant(v.codeHash, callerHash, d.callerSecret, d.now?.getTime()) : null;

  try {
    const delivery = await d.loadDelivery({ patientId: v.patientId, prescriptionId: v.prescriptionId, revisionId: v.revisionId, language: req.kind === "language" ? req.lang : null });
    if (!delivery) { await ev("wa_request_unavailable"); await reply(REPLY.unavailable); return "failed"; }
    const chooser = () => languageChooserPayload(to, [...LANGUAGE_CODES], delivery.language, grant);

    if (req.kind === "language_menu") {
      const c = chooser();
      if (c) await d.sendPayload(c);
      await ev("wa_language_menu_sent");
      return "menu_sent";
    }
    await d.sendPayload(textPayload(to, delivery.text));
    await ev("wa_text_sent", { language: delivery.language });
    const clip = await delivery.clip().catch(() => null);
    if (clip) {
      await d.sendVoice(to, clip, `parchi-${delivery.language}.mp3`);
      await ev("wa_request_voice_sent", { language: delivery.language });
    } else await ev("wa_request_voice_unavailable", { language: delivery.language });
    const c = chooser();
    if (c) await d.sendPayload(c).catch(() => undefined);
    await ev("wa_request_served", { language: delivery.language });
    return clip ? "delivered" : "text_only";
  } catch (e) {
    await ev("wa_request_failed").catch(() => undefined);
    await reply(REPLY.unavailable).catch(() => undefined);
    void e;
    return "failed";
  }
}
