import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "./client";
import { accessCodes, doseEvents, prescriptions, revisions } from "./schema";

/**
 * The doctor reopened (or edited) a confirmed prescription. One atomic batch:
 *  - prescription -> "draft" (every patient-facing read — access code, audio, reminders, calls — requires "confirmed")
 *  - every access code of its revisions revoked; pending doses superseded
 * Revision rows are never touched: the approved revision stays immutable in history. Idempotent.
 */
export async function reopenPrescription(id: string): Promise<{ reopened: boolean }> {
  const db = getDb();
  const [rx] = await db.select({ status: prescriptions.status }).from(prescriptions).where(eq(prescriptions.id, id)).limit(1);
  if (!rx || rx.status !== "confirmed") return { reopened: false };
  const revs = await db.select({ id: revisions.id }).from(revisions).where(eq(revisions.prescriptionId, id));
  const now = new Date();
  const ops: Parameters<typeof db.batch>[0][number][] = [
    db.update(prescriptions).set({ status: "draft", updatedAt: now }).where(eq(prescriptions.id, id)),
    db.update(doseEvents).set({ status: "superseded", recordedAt: now }).where(and(eq(doseEvents.prescriptionId, id), eq(doseEvents.status, "pending"))),
  ];
  if (revs.length) ops.push(db.update(accessCodes).set({ revokedAt: now }).where(and(inArray(accessCodes.revisionId, revs.map((r) => r.id)), isNull(accessCodes.revokedAt))));
  await db.batch(ops as [(typeof ops)[number], ...(typeof ops)[number][]]);
  return { reopened: true };
}
