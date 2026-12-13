import "server-only";
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { PatientAccess, VerifyDeps } from "../access/verify";
import { tail10 } from "../access/verify";
import { getDb } from "./client";
import { caregivers, patients, prescriptions } from "./schema";

/** Database side of the shared verification helper (lib/access/verify.ts). Shared by the Bolna tool route and WhatsApp. */
export async function getPatientAccess(patientId: string): Promise<PatientAccess | null> {
  const db = getDb();
  const [p] = await db.select({ id: patients.id, phone: patients.phone, consent: patients.consent }).from(patients).where(eq(patients.id, patientId)).limit(1);
  if (!p) return null;
  const cg = await db.select({ id: caregivers.id, number: caregivers.phone, consent: caregivers.consent }).from(caregivers).where(and(eq(caregivers.patientId, patientId), isNull(caregivers.removedAt)));
  return { patientId: p.id, phone: p.phone, consent: p.consent, caregivers: cg };
}

export async function findPatientsByNumber(number: string): Promise<string[]> {
  const tail = tail10(number);
  if (tail.length < 10) return [];
  const rows = await getDb().select({ id: patients.id }).from(patients).where(sql`right(regexp_replace(${patients.phone}, '\\D', '', 'g'), 10) = ${tail}`).limit(5);
  return rows.map((r) => r.id);
}

export async function currentPrescriptionForPatient(patientId: string): Promise<{ prescriptionId: string; revisionId: string } | null> {
  const [rx] = await getDb().select({ id: prescriptions.id, rev: prescriptions.currentRevisionId }).from(prescriptions)
    .where(and(eq(prescriptions.patientId, patientId), eq(prescriptions.status, "confirmed"), isNotNull(prescriptions.currentRevisionId))).orderBy(desc(prescriptions.updatedAt)).limit(1);
  return rx?.rev ? { prescriptionId: rx.id, revisionId: rx.rev } : null;
}

export const accessLookups = { getPatientAccess, findPatientsByNumber, currentPrescriptionForPatient } satisfies Pick<VerifyDeps, "getPatientAccess" | "findPatientsByNumber" | "currentPrescriptionForPatient">;
