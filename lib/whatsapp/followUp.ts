/**
 * Inbound WhatsApp quick-reply for an end-of-course follow-up (pure: runs inside processInboundMessage's transaction).
 * Authorised only when: the signed reference is valid, the follow-up exists, the sender's number matches the patient's registered
 * phone, the patient consents, and WE sent that question (attempt claimed). The answer is stored exactly as tapped; nothing is judged.
 */
import type { Tx } from "../data/repository";
import { saveFollowUpAnswers } from "../data/followUps";
import type { ChannelEvent } from "../data/models";
import { readFollowUpRef, withAnswer, type AttemptKey, type CourseFollowUp } from "../schedule/followUp";
import { phoneHash } from "./security";

const KEY: Record<string, AttemptKey> = { condition: "wa_condition", doctor: "wa_doctor", meds: "wa_meds" };

export async function applyFollowUpButton(
  tx: Tx, payload: string, base: ChannelEvent, senderHash: string | null, ctx: { secret: string; now: string },
): Promise<{ event: ChannelEvent; followUp: CourseFollowUp | null }> {
  const ref = readFollowUpRef(payload, ctx.secret);
  if (!ref) return { event: { ...base, processingStatus: "rejected_invalid_reference" }, followUp: null };
  const f = await tx.getCourseFollowUp(ref.id);
  const patient = f ? await tx.getPatient(f.patientId) : null;
  if (!f || !patient) return { event: { ...base, processingStatus: "rejected_invalid_reference" }, followUp: null };
  const link = { patientId: f.patientId, prescriptionId: f.prescriptionId, prescriptionRevision: f.prescriptionRevision };
  if (!senderHash || phoneHash(patient.phone, ctx.secret) !== senderHash) return { event: { ...base, processingStatus: "rejected_wrong_patient" }, followUp: null };
  if (!patient.communicationConsent) return { event: { ...base, ...link, processingStatus: "rejected_no_consent" }, followUp: null };
  const st = f.attempts[KEY[ref.q]].status;
  if (st === "prepared" || st === "skipped") return { event: { ...base, ...link, processingStatus: "rejected_invalid_reference" }, followUp: null };
  const next = withAnswer(f.answers.whatsapp, ref.q, ref.answer);
  if (!next) return { event: { ...base, ...link, processingStatus: "rejected_invalid_reference" }, followUp: null };
  const saved = await saveFollowUpAnswers(tx, f, "whatsapp", next, ctx.now);
  return { event: { ...base, ...link, processingStatus: "response_recorded" }, followUp: saved };
}
