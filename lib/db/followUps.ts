import "server-only";
import { eq } from "drizzle-orm";
import { assistanceMessage, type CourseFollowUp } from "../schedule/followUp";
import type { ParchiRepositories } from "../data/repository";
import { getDb } from "./client";
import { assistanceRequests, patients, prescriptions } from "./schema";

/**
 * Raises the doctor's assistance request for a follow-up that needs a doctor (reuses the queue behind /api/assistance and AssistanceQueue).
 * Deterministic id => at most one request per follow-up; safe to call again (webhook redelivery, worker sweep). Returns true when created.
 *
 * assistance_requests has foreign keys to the legacy patients / prescriptions tables, while cloud-mode records live in parchi_docs.
 * The links are therefore set only when those rows exist; otherwise the request is still raised and carries the patient's name in its text.
 */
export async function raiseFollowUpAssistance(repos: ParchiRepositories, followUpId: string): Promise<boolean> {
  const f = await repos.followUps.get(followUpId);
  if (!f || f.status !== "needs_doctor") return false;
  const db = getDb();
  const patient = await repos.patients.get(f.patientId);
  const [legacyPatient] = await db.select({ id: patients.id }).from(patients).where(eq(patients.id, f.patientId)).limit(1);
  const [legacyRx] = await db.select({ id: prescriptions.id }).from(prescriptions).where(eq(prescriptions.id, f.prescriptionId)).limit(1);
  const terms = f.voice?.emergencyTerms ?? [];
  const channel = f.answers.voice.needsDoctor || terms.length ? "call" : "whatsapp";
  const message = `${legacyPatient ? "" : `Patient: ${patient?.name ?? "unknown"}. `}${assistanceMessage(f)}`;
  const rows = await db.insert(assistanceRequests).values({
    id: `${f.id}:needs_doctor`, prescriptionId: legacyRx?.id ?? null, patientId: legacyPatient?.id ?? null, callKey: null, channel, message,
    urgent: terms.length > 0, urgentTerms: terms.length ? terms.join("|") : null,
  }).onConflictDoNothing().returning({ id: assistanceRequests.id });
  await repos.followUps.markAssistanceRaised(f.id);
  return rows.length > 0;
}

/** Heals follow-ups that need a doctor but have no assistance request yet (called by the worker). */
export async function sweepFollowUpAssistance(repos: ParchiRepositories): Promise<number> {
  let n = 0;
  for (const f of await repos.followUps.pendingAssistance()) if (await raiseFollowUpAssistance(repos, f.id)) n++;
  return n;
}

export type { CourseFollowUp };
