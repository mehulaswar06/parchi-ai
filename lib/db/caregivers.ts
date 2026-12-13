import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import { MAX_CAREGIVERS, type CaregiverInput, type CaregiverView } from "../caregivers";
import { tail10 } from "../access/verify";
import { getDb } from "./client";
import { caregivers } from "./schema";

export class CaregiverError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

const view = (r: typeof caregivers.$inferSelect): CaregiverView => ({ id: r.id, name: r.name, relationship: r.relationship, phone: r.phone, consent: r.consent, createdAt: r.createdAt.toISOString() });

export async function listCaregivers(patientId: string): Promise<CaregiverView[]> {
  const rows = await getDb().select().from(caregivers).where(and(eq(caregivers.patientId, patientId), isNull(caregivers.removedAt))).orderBy(asc(caregivers.createdAt));
  return rows.map(view);
}

export async function addCaregiver(patientId: string, input: CaregiverInput): Promise<CaregiverView> {
  const existing = await listCaregivers(patientId);
  if (existing.length >= MAX_CAREGIVERS) throw new CaregiverError(409, "limit", `At most ${MAX_CAREGIVERS} caregivers per patient.`);
  if (existing.some((c) => tail10(c.phone) === tail10(input.phone))) throw new CaregiverError(409, "duplicate", "That number is already registered for this patient.");
  const now = new Date();
  const row = { id: randomUUID(), patientId, name: input.name, relationship: input.relationship, phone: input.phone, consent: true, consentAt: now, createdAt: now, removedAt: null };
  await getDb().insert(caregivers).values(row);
  return view(row);
}

/** Soft delete: the row stays for audit but no longer verifies. Returns false when it does not exist for this patient. */
export async function removeCaregiver(patientId: string, caregiverId: string): Promise<boolean> {
  const res = await getDb().update(caregivers).set({ removedAt: new Date() })
    .where(and(eq(caregivers.id, caregiverId), eq(caregivers.patientId, patientId), isNull(caregivers.removedAt))).returning({ id: caregivers.id });
  return res.length > 0;
}
