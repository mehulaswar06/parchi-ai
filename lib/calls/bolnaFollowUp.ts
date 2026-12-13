/**
 * Bolna end-of-course follow-up call -> structured answers (no server-only: driven by scripts/followup-check.ts with the in-memory backend).
 * The execution id stored on the follow-up's voice attempt is the ONLY binding from a webhook to a follow-up. A completed, non-voicemail
 * call records ONLY the strict enum answers the agent extracted (unknown/free text is ignored, never guessed). Emergency phrases the
 * patient said are flagged for the doctor (lib/emergency.ts) and are not interpreted. Redelivery is a no-op.
 */
import type { ParchiRepositories } from "../data/repository";
import { saveFollowUpAnswers } from "../data/followUps";
import { patientText } from "../assistance";
import { detectEmergency } from "../emergency";
import { hasAnyAnswer, parseVoiceAnswers, type CourseFollowUp } from "../schedule/followUp";
import type { BolnaCallEnd } from "./bolnaPayload";

export type FollowUpEndResult = "unknown_followup" | "status_only" | "no_answer" | "recorded" | "duplicate";

export async function processBolnaFollowUpEnd(repos: ParchiRepositories, p: BolnaCallEnd, now = new Date().toISOString()): Promise<{ result: FollowUpEndResult; followUp: CourseFollowUp | null }> {
  const f0 = (await repos.backend.listCourseFollowUps()).find((f) => f.attempts.voice.providerMessageId === p.executionId);
  if (!f0) return { result: "unknown_followup", followUp: null };
  if (p.status !== "completed" || p.voicemail) return { result: "status_only", followUp: f0 };
  if (f0.voice?.executionId === p.executionId) return { result: "duplicate", followUp: f0 }; // redelivery
  const answers = parseVoiceAnswers(p.answers);
  const terms = detectEmergency([patientText(p.transcript), ...Object.values(p.answers)].join("\n")).map((t) => t.label);
  if (!hasAnyAnswer(answers) && !terms.length) return { result: "no_answer", followUp: f0 };
  return repos.backend.transaction(async (tx) => {
    const f = await tx.getCourseFollowUp(f0.id);
    if (!f) return { result: "unknown_followup" as const, followUp: null };
    if (f.voice?.executionId === p.executionId) return { result: "duplicate" as const, followUp: f };
    const patient = await tx.getPatient(f.patientId);
    if (!patient?.communicationConsent) return { result: "no_answer" as const, followUp: f }; // consent withdrawn since the call was placed
    const saved = await saveFollowUpAnswers(tx, f, "voice", answers, now, {
      executionId: p.executionId, completedAt: now, summary: p.summary, transcript: p.transcript ? p.transcript.slice(0, 4_000) : null, emergencyTerms: terms,
    });
    return { result: "recorded" as const, followUp: saved };
  });
}
