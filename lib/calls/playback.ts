import "server-only";
import { audioTokenSecret, signAudioToken } from "@/lib/audioToken";
import { getLatestConfirmedRevision, latestAudioVersion } from "@/lib/db/audio";
import type { CallLang } from "./flow";

/**
 * Signed URL for the approved audio of the prescription's LATEST confirmed revision in `lang`, or null when there is no
 * confirmed revision / clip (never falls back to text-to-speech). A fresh short-lived token is minted per play.
 * The fetch route re-checks latest+confirmed, so a superseded revision stops playing even with a valid token.
 */
export async function approvedAudioUrl(prescriptionId: string, lang: CallLang, baseUrl: string): Promise<string | null> {
  const secret = audioTokenSecret();
  if (!secret) return null;
  const rev = await getLatestConfirmedRevision(prescriptionId);
  if (!rev) return null;
  const av = await latestAudioVersion(rev.id, lang);
  if (av === null) return null;
  return `${baseUrl}/api/audio/${signAudioToken({ rev: rev.id, lang, av }, secret)}`;
}
