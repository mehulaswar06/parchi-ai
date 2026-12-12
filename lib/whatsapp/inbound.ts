import "server-only";
import type { RevisionSnapshot } from "../confirm";
import { getServableClip, getLatestConfirmedRevision, latestAudioVersion } from "../db/audio";
import { getRevision } from "../db/revisions";
import { hasVoiceSent, patientsByPhone, recordDoseTaken, recordHelp, recordOptOut, recordWaEvent } from "../db/whatsapp";
import { getWhatsAppConfig } from "./config";
import { classifyReply, normalizePhone } from "./format";
import { sendAudio, uploadMedia } from "./graph";

/** Applies one inbound patient message (Twilio or Meta) to the shared model. Only allow-listed senders are acted on. */
export async function handleInbound(m: { from: string; text?: string | null; payload?: string | null }) {
  const cfg = getWhatsAppConfig();
  const from = normalizePhone(m.from);
  if (!cfg.allowed.includes(from)) return;
  const reply = classifyReply(m);
  if (reply.kind === "unknown") return;
  const matches = await patientsByPhone(from);
  // Ambiguous or unknown sender: do nothing rather than attribute a response to the wrong patient.
  if (matches.length !== 1) return;
  const patient = matches[0];
  if (reply.kind === "stop") return recordOptOut(patient.id);
  if (reply.kind === "help") { await recordHelp(patient.id); return; }
  if (reply.kind === "taken") { await recordDoseTaken(patient.id); return; }
  if (reply.kind === "listen" && cfg.provider === "meta" && reply.revisionId) await sendVoiceFor(reply.revisionId, patient.id, from);
}

/** Meta: the quick-reply tap opened the 24h window; send the APPROVED audio of the revision, only if it is still the live one. */
async function sendVoiceFor(revisionId: string, patientId: string, to: string) {
  const rev = await getRevision(revisionId);
  const snap = rev?.snapshot as RevisionSnapshot | undefined;
  if (!rev || snap?.patient.id !== patientId || (await hasVoiceSent(revisionId))) return;
  const live = await getLatestConfirmedRevision(rev.prescriptionId);
  if (live?.id !== rev.id) return;
  const lang = snap.patient.language;
  const av = await latestAudioVersion(rev.id, lang);
  if (av === null) return;
  const clip = await getServableClip(rev.id, lang, av);
  if (!clip) return;
  try {
    const mediaId = await uploadMedia(clip.data, clip.mimeType, `parchi-${lang}.mp3`);
    const sid = await sendAudio(to, mediaId);
    await recordWaEvent({ sid, type: "wa_voice_sent", revisionId: rev.id, language: lang });
  } catch (e) { console.warn(`[whatsapp] voice note send failed: ${(e as Error).name}`); }
}
