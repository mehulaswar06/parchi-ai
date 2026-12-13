/**
 * Pure shaping for the doctor's assistance queue (no DB, no server-only) so it can be unit-checked with tsx.
 * A help request is a to-do for the doctor's team: who, when, what the patient said (transcript) and where the recording is.
 * Parchi never interprets the transcript clinically. Emergency phrases only set `urgent`; see lib/emergency.ts.
 */
import { shapeOutcome, type CallOutcome } from "./activity";
import { detectEmergency, type EmergencyHit } from "./emergency";

export interface RawAssistanceRow {
  id: string; channel: string; message: string | null; status: string; createdAt: Date; resolvedAt: Date | null;
  urgent: boolean; urgentTerms: string | null; callKey: string | null; prescriptionId: string | null; patientId: string | null; patientName: string | null;
}
export interface AssistanceItem {
  id: string; patientId: string | null; patientName: string; prescriptionId: string | null; channel: string; message: string | null;
  open: boolean; urgent: boolean; emergencyTerms: string[]; createdAt: string; resolvedAt: string | null;
  /** Transcript / summary / answers of the call that raised it (null for key-press or WhatsApp requests). */
  outcome: CallOutcome | null;
  /** The recording URL itself never leaves the server: the doctor opens it through /api/assistance/recording?id=. */
  hasRecording: boolean;
}
export interface AssistanceQueue { items: AssistanceItem[]; open: number; urgentOpen: number; generatedAt: string }

/** Urgent first, then open before resolved, then the request waiting longest first. Stable. */
export function compareAssistance(a: Pick<AssistanceItem, "urgent" | "open" | "createdAt" | "id">, b: Pick<AssistanceItem, "urgent" | "open" | "createdAt" | "id">): number {
  return Number(b.open) - Number(a.open) || Number(b.urgent && b.open) - Number(a.urgent && a.open) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

export function shapeAssistanceQueue(rows: RawAssistanceRow[], outcomes: Map<string, unknown>, now = new Date()): AssistanceQueue {
  const items = rows.map((r): AssistanceItem => {
    const outcome = r.callKey && outcomes.has(r.callKey) ? shapeOutcome(outcomes.get(r.callKey)) : null;
    return {
      id: r.id, patientId: r.patientId, patientName: r.patientName ?? "Unknown patient", prescriptionId: r.prescriptionId, channel: r.channel, message: r.message,
      open: r.status === "open", urgent: r.urgent, emergencyTerms: r.urgentTerms ? r.urgentTerms.split("|").filter(Boolean) : [],
      createdAt: r.createdAt.toISOString(), resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null, outcome, hasRecording: !!outcome?.hasRecording,
    };
  }).sort(compareAssistance);
  const open = items.filter((i) => i.open);
  return { items, open: open.length, urgentOpen: open.filter((i) => i.urgent).length, generatedAt: now.toISOString() };
}

const HELP_KEY = /^(needs?_help|help(_requested|_needed)?|assistance(_requested)?|needs?_assistance|asked_for_help)$/;
const YES = /^\s*(yes|true|y|1|haan|ha|han|हाँ|हां|हा|हो)\b/i;
const norm = (k: string) => k.trim().toLowerCase().replace(/[\s-]+/g, "_");

/** Lines the patient spoke. Transcripts with role prefixes ("assistant:" / "user:") drop the agent's own lines (it may read out safety advice); unprefixed transcripts are scanned whole. */
export function patientText(transcript: string | null): string {
  if (!transcript) return "";
  const lines = transcript.split(/\r?\n/);
  const role = /^\s*(assistant|agent|bot|ai|user|patient|customer|human)\s*:/i;
  if (!lines.some((l) => role.test(l))) return transcript;
  return lines.filter((l) => !/^\s*(assistant|agent|bot|ai)\s*:/i.test(l)).join("\n");
}

export interface HelpDecision { raise: boolean; helpAsked: boolean; urgent: boolean; terms: EmergencyHit[] }
/**
 * Decides, from a finished Bolna call, whether to open an assistance request. Raised when the extracted answers say the
 * patient wants help (needs_help = yes) OR emergency phrases appear in what the patient said / extracted. Never inspects tone or severity.
 */
export function decideBolnaHelp(p: { answers: Record<string, string>; transcript: string | null }): HelpDecision {
  const helpAsked = Object.entries(p.answers).some(([k, v]) => HELP_KEY.test(norm(k)) && YES.test(v));
  const terms = detectEmergency([patientText(p.transcript), ...Object.values(p.answers)].join("\n"));
  return { raise: helpAsked || terms.length > 0, helpAsked, urgent: terms.length > 0, terms };
}

export const helpMessage = (d: HelpDecision) =>
  d.helpAsked ? "Patient asked for help during a follow-up call." : "Patient said an emergency phrase during a follow-up call. Review the transcript.";
