import "server-only";
import { audioTokenSecret, signAudioToken } from "../audioToken";
import { getAiConfig } from "../ai/config";
import { generateJson } from "../ai/gemini";
import type { RevisionSnapshot } from "../confirm";
import type { ParchiRepositories } from "../data/repository";
import { generateRevisionAudio, getLatestConfirmedRevision, latestAudioVersion } from "../db/audio";
import { latestConfirmedRx, patientForSender, recordHelp, recordLatestDueDose, recordOptOut, recordWaEvent, recordWhatsAppDoseResponse } from "../db/whatsapp";
import { getWhatsAppConfig } from "./config";
import type { InboundMessage } from "./envelope";
import { buildMessageText, normalizePhone } from "./format";
import { WhatsAppError, sendAudioLink, sendText } from "./graph";
import { processInboundMessage, type ProcessContext, type ProcessOutcome } from "./process";
import { readReminderRef } from "./security";
import { AI_INTENT_SCHEMA, AI_INTENT_SYSTEM, ASSISTANT_INTENTS, ruleIntent, toReplyIntent, type AssistantIntent } from "./understand";
import { downloadVoiceNote, transcribeVoiceNote } from "./voiceNote";

/**
 * Parchi's WhatsApp assistant (Meta Cloud API). It understands a patient's typed message or voice note, records an
 * explicit dose response, and replies ONLY with the doctor-approved prescription (text + approved voice note) or a
 * fixed phrase in the patient's language. It never gives medical advice. Voice-note audio and message text are
 * processed in memory and never stored; only the structured outcome is recorded.
 *
 * Replies go only to allow-listed senders who match exactly one patient with consent. Free WhatsApp replies are
 * deliverable inside the 24-hour window the patient's own message opened.
 */
type Lang = "hi" | "mr";
const lang = (l: string | null | undefined): Lang => (l === "mr" ? "mr" : "hi");

const R = {
  hi: {
    greeting: (n: string) => `नमस्ते ${n} जी! मैं Parchi हूँ, आपके डॉक्टर का दवा सहायक।\n\n• अपनी दवा की जानकारी के लिए "दवा" लिखें या voice note भेजें।\n• दवा ले ली हो तो "ले ली" लिखें, नहीं ली हो तो "नहीं ली"।\n• मदद चाहिए तो "मदद" लिखें।`,
    voiceCaption: "🔊 आपकी दवा की पूरी जानकारी इस voice note में है।",
    noRx: "अभी आपके लिए डॉक्टर की कोई स्वीकृत पर्ची नहीं मिली। कृपया अपने क्लिनिक से संपर्क करें।",
    taken: "धन्यवाद! दर्ज कर लिया गया कि आपने दवा ले ली। ✅",
    notTaken: "ठीक है, दर्ज कर लिया गया कि अभी दवा नहीं ली। कृपया समय पर ले लें।",
    noDose: "धन्यवाद, आपका संदेश मिल गया। अभी ऐसी कोई खुराक नहीं मिली जिसका समय हुआ हो। रिमाइंडर आने पर उसके बटन से बताएँ।",
    confirm: 'क्या आपने दवा ले ली? पक्का करने के लिए "ले ली" या "नहीं ली" लिखें।',
    help: "आपका अनुरोध दर्ज कर लिया गया है, क्लिनिक जल्द आपसे संपर्क करेगा। तबीयत ज़्यादा खराब हो तो तुरंत नज़दीकी डॉक्टर या अस्पताल जाएँ।",
    stop: "ठीक है, अब आपको Parchi से संदेश नहीं भेजे जाएँगे।",
    medical: 'माफ़ कीजिए, मैं सिर्फ़ आपके डॉक्टर की लिखी दवा की जानकारी दे सकता हूँ। इस सवाल के लिए "मदद" लिखें, क्लिनिक आपसे संपर्क करेगा।',
    voiceFail: "माफ़ कीजिए, voice note साफ़ समझ नहीं आया। कृपया दोबारा भेजें या लिखकर बताएँ।",
    other: 'माफ़ कीजिए, मैं समझ नहीं पाया। दवा की जानकारी के लिए "दवा" लिखें, मदद के लिए "मदद"।',
    buttonFail: "माफ़ कीजिए, यह रिमाइंडर अब मान्य नहीं है। नई जानकारी के लिए \"दवा\" लिखें।",
  },
  mr: {
    greeting: (n: string) => `नमस्कार ${n}! मी Parchi, तुमच्या डॉक्टरांचा औषध सहाय्यक.\n\n• तुमच्या औषधांच्या माहितीसाठी "औषध" लिहा किंवा voice note पाठवा.\n• औषध घेतले असेल तर "घेतले" लिहा, घेतले नसेल तर "घेतले नाही".\n• मदत हवी असल्यास "मदत" लिहा.`,
    voiceCaption: "🔊 तुमच्या औषधांची पूर्ण माहिती या voice note मध्ये आहे.",
    noRx: "सध्या तुमच्यासाठी डॉक्टरांची मंजूर चिठ्ठी सापडली नाही. कृपया तुमच्या क्लिनिकशी संपर्क साधा.",
    taken: "धन्यवाद! तुम्ही औषध घेतल्याची नोंद केली आहे. ✅",
    notTaken: "ठीक आहे, अजून औषध घेतले नाही अशी नोंद केली आहे. कृपया वेळेवर घ्या.",
    noDose: "धन्यवाद, तुमचा संदेश मिळाला. सध्या वेळ झालेली कोणतीही मात्रा सापडली नाही. स्मरणपत्र आल्यावर त्यातील बटण दाबा.",
    confirm: 'तुम्ही औषध घेतले का? खात्रीसाठी "घेतले" किंवा "घेतले नाही" लिहा.',
    help: "तुमची विनंती नोंदवली आहे, क्लिनिक लवकरच संपर्क साधेल. तब्येत जास्त बिघडली असल्यास लगेच जवळच्या डॉक्टरकडे किंवा रुग्णालयात जा.",
    stop: "ठीक आहे, आता तुम्हाला Parchi कडून संदेश पाठवले जाणार नाहीत.",
    medical: 'माफ करा, मी फक्त तुमच्या डॉक्टरांनी लिहिलेल्या औषधांची माहिती देऊ शकतो. या प्रश्नासाठी "मदत" लिहा, क्लिनिक संपर्क साधेल.',
    voiceFail: "माफ करा, voice note नीट समजला नाही. कृपया पुन्हा पाठवा किंवा लिहून सांगा.",
    other: 'माफ करा, मला समजले नाही. औषधांच्या माहितीसाठी "औषध" लिहा, मदतीसाठी "मदत".',
    buttonFail: "माफ करा, हे स्मरणपत्र आता वैध नाही. नवीन माहितीसाठी \"औषध\" लिहा.",
  },
} as const;

const firstName = (name: string) => name.replace(/\s*\(synthetic\)\s*/i, " ").trim().split(/\s+/)[0] || "";

/** Sends a reply, logging only the provider error code (never the text or number). */
async function reply(to: string, body: string) {
  try { return await sendText(to, body); } catch (e) { console.warn(`[parchi:assistant] reply failed code=${e instanceof WhatsAppError ? e.code : (e as Error).name}`); return null; }
}

/** AI fallback: labels only, never writes the reply. Off (null) when AI is not configured or fails. */
async function aiIntent(text: string): Promise<AssistantIntent | null> {
  if (!getAiConfig().enabled) return null;
  const r = await generateJson({ system: AI_INTENT_SYSTEM, contents: text, schema: AI_INTENT_SCHEMA, task: "whatsapp_intent" }).catch(() => null);
  const intent = r && r.ok ? (r.json as { intent?: string } | null)?.intent : null;
  return intent && (ASSISTANT_INTENTS as string[]).includes(intent) ? (intent as AssistantIntent) : null;
}

/** The approved prescription: voice note (generated from the approved script if missing) and/or text. */
async function sendPrescription(to: string, patientId: string, l: Lang, voiceFirst: boolean) {
  const rx = await latestConfirmedRx(patientId);
  const rev = rx ? await getLatestConfirmedRevision(rx.id) : null;
  const snap = rev?.snapshot as RevisionSnapshot | undefined;
  const lines = snap?.scripts?.[l]?.lines ?? snap?.scripts?.[l === "hi" ? "mr" : "hi"]?.lines;
  if (!rx || !rev || !lines?.length) return reply(to, R[l].noRx);
  const sendVoice = async () => {
    const secret = audioTokenSecret();
    const base = getWhatsAppConfig().twilio.publicBaseUrl;
    if (!secret || !/^https:\/\//.test(base)) return false;
    let av = await latestAudioVersion(rev.id, l);
    if (av === null) {
      await generateRevisionAudio(rx.id, [l]).catch((e) => console.warn(`[parchi:assistant] audio generation failed: ${(e as Error).name}`));
      av = await latestAudioVersion(rev.id, l);
    }
    if (av === null) return false;
    try {
      const sid = await sendAudioLink(to, `${base}/api/audio/${signAudioToken({ rev: rev.id, lang: l, av }, secret)}`);
      await recordWaEvent({ sid, type: "wa_voice_sent", revisionId: rev.id, language: l }).catch(() => undefined);
      return true;
    } catch (e) { console.warn(`[parchi:assistant] voice send failed code=${e instanceof WhatsAppError ? e.code : (e as Error).name}`); return false; }
  };
  const sendWritten = async () => {
    const sid = await reply(to, buildMessageText(lines, l));
    if (sid) await recordWaEvent({ sid, type: "wa_sent", revisionId: rev.id, language: l }).catch(() => undefined);
  };
  if (voiceFirst) {
    // Asked by voice note: answer with the approved voice note, plus the written instructions to keep.
    if (await sendVoice()) { await reply(to, R[l].voiceCaption); await sendWritten(); } else await sendWritten();
  } else {
    await sendWritten();
    await sendVoice();
  }
}

/**
 * A typed message or voice note: understand it, record it (idempotent by provider message id), then reply.
 * Duplicate deliveries (Meta retries) are recorded once and answered once.
 */
export async function handleConversation(repos: ParchiRepositories, msg: Extract<InboundMessage, { kind: "text" | "audio" }>, ctx: ProcessContext): Promise<ProcessOutcome | null> {
  const cfg = getWhatsAppConfig();
  const from = normalizePhone(msg.from);
  const allowed = cfg.enabled && cfg.provider === "meta" && cfg.allowed.includes(from);
  const patient = allowed ? await patientForSender(from) : null;
  const l = lang(patient?.language);

  let text: string | null = msg.kind === "text" ? msg.text : null;
  if (msg.kind === "audio" && patient) {
    const audio = await downloadVoiceNote(msg.mediaId).catch(() => null);
    text = audio ? await transcribeVoiceNote(audio).catch(() => null) : null;
  }
  const intent: AssistantIntent = text ? (ruleIntent(text) ?? (await aiIntent(text)) ?? "other") : "other";
  // Dose reports are recorded only from the deterministic rules (an explicit "le li" / "nahi li"); an AI-only reading asks to confirm.
  const ruled = text ? ruleIntent(text) : null;
  const recordIntent = ruled && (ruled === "taken" || ruled === "not_taken" || ruled === "need_help") ? toReplyIntent(ruled) : "UNKNOWN";
  const outcome = await processInboundMessage(repos, msg.kind === "audio"
    ? { kind: "text", id: msg.id, from: msg.from, timestamp: msg.timestamp, contextId: msg.contextId, text: text ?? "", intent: recordIntent, via: "audio" }
    : { ...msg, intent: recordIntent }, ctx);
  if (outcome.duplicate || !allowed) return outcome;
  if (!patient) return outcome; // unknown or ambiguous sender: nothing is disclosed or recorded against anyone
  if (!patient.consent) return outcome; // opted out: no replies
  const voice = msg.kind === "audio";
  if (voice && !text) { await reply(from, R[l].voiceFail); return outcome; }

  switch (intent) {
    case "greeting": await reply(from, R[l].greeting(firstName(patient.name))); break;
    case "prescription": await sendPrescription(from, patient.id, l, voice); break;
    case "taken":
    case "not_taken": {
      if (recordIntent === "UNKNOWN") { await reply(from, R[l].confirm); break; }
      const outcomeName = intent === "taken" ? "taken" : "not_taken";
      const recorded = outcome.processingStatus === "response_recorded" || (await recordLatestDueDose(patient.id, outcomeName).catch(() => false));
      await reply(from, recorded ? (intent === "taken" ? R[l].taken : R[l].notTaken) : R[l].noDose);
      break;
    }
    case "need_help": await recordHelp(patient.id).catch(() => false); await reply(from, R[l].help); break;
    case "stop": await recordOptOut(patient.id); await reply(from, R[l].stop); break;
    case "medical_question": await reply(from, R[l].medical); break;
    default: await reply(from, R[l].other);
  }
  return outcome;
}

/**
 * After a reminder button tap was processed: acknowledge it. A tap on a doctor-sent reminder for a prescription dose
 * (not a scheduled-reminder dose) is recorded here against that dose.
 */
export async function followUpButton(msg: Extract<InboundMessage, { kind: "button" }>, outcome: ProcessOutcome, refSecret: string) {
  const cfg = getWhatsAppConfig();
  const from = normalizePhone(msg.from);
  if (outcome.duplicate || !cfg.enabled || cfg.provider !== "meta" || !cfg.allowed.includes(from)) return;
  const patient = await patientForSender(from);
  const l = lang(patient?.language);
  const ref = readReminderRef(msg.payload, refSecret);
  if (!ref) return;
  const ack = ref.intent === "TAKEN" ? R[l].taken : ref.intent === "NOT_YET" ? R[l].notTaken : R[l].help;
  if (outcome.processingStatus === "response_recorded") { await reply(from, ack); return; }
  if (outcome.processingStatus === "rejected_invalid_reference") {
    const r = await recordWhatsAppDoseResponse(ref.doseEventId, ref.intent === "TAKEN" ? "taken" : ref.intent === "NOT_YET" ? "not_taken" : "help", from).catch(() => ({ recorded: false }));
    await reply(from, r.recorded ? ack : R[l].buttonFail);
    return;
  }
  if (outcome.processingStatus.startsWith("rejected")) await reply(from, R[l].buttonFail);
}
