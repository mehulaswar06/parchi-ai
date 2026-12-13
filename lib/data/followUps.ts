import type { Tx } from "./repository";
import { statusOf, type CourseFollowUp, type FollowUpAnswers, type VoiceOutcome } from "../schedule/followUp";

type Channel = "whatsapp" | "voice";

/**
 * Persists one channel's answers on a follow-up (inside the caller's transaction) and, the first time the follow-up becomes
 * "needs_doctor", opens ONE FollowUpAlert (deterministic id, never re-opened after the doctor resolves it).
 */
export async function saveFollowUpAnswers(tx: Tx, f: CourseFollowUp, channel: Channel, next: FollowUpAnswers, now: string, voice?: VoiceOutcome): Promise<CourseFollowUp> {
  const updated: CourseFollowUp = { ...f, answers: { ...f.answers, [channel]: next }, answeredAt: { ...f.answeredAt, [channel]: now }, voice: voice ?? f.voice };
  updated.status = statusOf(updated);
  if (updated.status === "needs_doctor" && f.status !== "needs_doctor")
    tx.putAlert({ id: `al_${f.id}`, patientId: f.patientId, prescriptionId: f.prescriptionId, reason: "patient_reported_attention", status: "open", createdAt: now, resolvedAt: null, synthetic: true });
  tx.putCourseFollowUp(updated);
  return updated;
}
