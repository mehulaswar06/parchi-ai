/** Pure shaping of end-of-course follow-ups for the doctor (no DB, no server-only). Reports what the patient said; adds no interpretation. */
import type { CourseFollowUp, FollowUpAnswers } from "./schedule/followUp";

export interface FollowUpItem {
  id: string; patientId: string; patientName: string; prescriptionId: string; courseEndedAt: string;
  needsDoctor: boolean; emergencyTerms: string[];
  whatsapp: FollowUpAnswers; voice: FollowUpAnswers; summary: string | null; transcript: string | null;
  /** Per channel: not yet sent / sent, awaiting reply / answered / failed. */
  progress: { whatsapp: "pending" | "awaiting_reply" | "answered" | "failed"; voice: "pending" | "awaiting_reply" | "answered" | "failed" };
}

function progress(f: CourseFollowUp, ch: "whatsapp" | "voice"): FollowUpItem["progress"]["whatsapp"] {
  if (f.answeredAt[ch]) return "answered";
  const keys = ch === "voice" ? ["voice" as const] : (["wa_condition", "wa_doctor", "wa_meds"] as const);
  const st = keys.map((k) => f.attempts[k].status);
  if (st.every((s) => s === "failed" || s === "skipped")) return "failed";
  return st.some((s) => s === "sent" || s === "sending") ? "awaiting_reply" : "pending";
}

export function shapeFollowUps(list: CourseFollowUp[], names: Map<string, string>): FollowUpItem[] {
  return list
    .map((f): FollowUpItem => ({
      id: f.id, patientId: f.patientId, patientName: names.get(f.patientId) ?? "Unknown patient", prescriptionId: f.prescriptionId, courseEndedAt: f.courseEndedAt,
      needsDoctor: f.status === "needs_doctor", emergencyTerms: f.voice?.emergencyTerms ?? [], whatsapp: f.answers.whatsapp, voice: f.answers.voice,
      summary: f.voice?.summary ?? null, transcript: f.voice?.transcript ?? null, progress: { whatsapp: progress(f, "whatsapp"), voice: progress(f, "voice") },
    }))
    .sort((a, b) => Number(b.needsDoctor) - Number(a.needsDoctor) || b.courseEndedAt.localeCompare(a.courseEndedAt) || a.id.localeCompare(b.id));
}
