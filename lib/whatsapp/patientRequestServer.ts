import "server-only";
import { accessCodeSecret, hashAccessCode, type RevisionSnapshot } from "../confirm";
import { getLatestConfirmedRevision, getServableClip, latestAudioVersion, ensureRevisionAudio } from "../db/audio";
import { accessLookups } from "../db/access";
import { isDbConfigured } from "../db/client";
import { lookupCode, recentFailures, recordAccessEvent } from "../db/inbound";
import { waSessionSeen } from "../db/whatsapp";
import { DEFAULT_LANGUAGE, isLanguage } from "../languages";
import type { InboundMessage } from "./envelope";
import { getWhatsAppConfig } from "./config";
import { buildMessageText, normalizePhone } from "./format";
import { sendAudio, sendInteractive, uploadMedia } from "./graph";
import { classifyPatientRequest, handlePatientRequest, type Delivery, type RequestDeps } from "./patientRequest";

/** What lib/whatsapp/handler.ts asks: "is this inbound message a patient request? if so you handled it". */
export interface PatientRequestHandler { handle(m: InboundMessage): Promise<boolean> }

/** Null (feature off, messages fall through to the reminder-reply flow) unless Meta sending, the database and the PIN secret are all configured. */
export function getPatientRequestHandler(defer?: (fn: () => Promise<void>) => void): PatientRequestHandler | null {
  const cfg = getWhatsAppConfig();
  const secret = accessCodeSecret();
  if (cfg.provider !== "meta" || !cfg.token || !cfg.phoneId || !cfg.allowed.length || !secret || !isDbConfigured()) return null;
  const deps: RequestDeps = {
    lookupCode, recentFailures, recordAccessEvent, ...accessLookups,
    hashCode: (c) => hashAccessCode(c, secret), callerSecret: secret,
    sessionSeen: waSessionSeen,
    loadDelivery: async ({ prescriptionId, revisionId, language }): Promise<Delivery | null> => {
      const rev = await getLatestConfirmedRevision(prescriptionId);
      if (!rev || rev.id !== revisionId) return null; // superseded since verification
      const snap = rev.snapshot as RevisionSnapshot;
      const lang = language && isLanguage(language) ? language : isLanguage(snap.patient?.language) ? snap.patient.language : DEFAULT_LANGUAGE;
      const lines = snap.scripts?.[lang]?.lines;
      if (!lines?.length) return null;
      return {
        language: lang,
        text: buildMessageText(lines, lang),
        clip: async () => {
          const av = await latestAudioVersion(revisionId, lang);
          const existing = av === null ? null : await getServableClip(revisionId, lang, av); // pinned to the script hash, live revision only
          if (existing) return existing;
          const made = await ensureRevisionAudio(prescriptionId, lang, revisionId); // on request: generate + cache a new versioned clip
          return getServableClip(revisionId, lang, made.audioVersion);
        },
      };
    },
    sendPayload: (p) => sendInteractive(p),
    sendVoice: async (to, clip, filename) => sendAudio(to, await uploadMedia(clip.data, clip.mimeType, filename)),
    canSendTo: (n) => cfg.allowed.includes(normalizePhone(n)),
  };
  return { handle: async (m) => { const req = classifyPatientRequest(m); if (!req) return false; await handlePatientRequest(deps, { id: m.id, from: m.from }, req, { defer }); return true; } };
}
