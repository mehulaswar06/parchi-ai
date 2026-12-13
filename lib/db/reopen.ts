import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { getDb } from "./client";
import { doseEvents, prescriptions } from "./schema";

/**
 * When the doctor reopens a confirmed prescription for editing, the server-side approval record (the one behind
 * patient access codes, stored audio, calls and WhatsApp) must stop serving the old revision immediately.
 * Every server consumer already requires prescriptions.status === "confirmed", so flipping it to "draft" withdraws
 * the old audio/codes until POST /api/prescriptions/confirm records the renewed approval. Revision rows are never
 * touched (append-only); only FUTURE pending doses are superseded, past ones stay as history.
 */
export async function invalidateLegacyApproval(prescriptionId: string, now = new Date()): Promise<void> {
  const db = getDb();
  await db.batch([
    db.update(prescriptions).set({ status: "draft", updatedAt: now }).where(and(eq(prescriptions.id, prescriptionId), eq(prescriptions.status, "confirmed"))),
    db.update(doseEvents).set({ status: "superseded", recordedAt: now }).where(and(eq(doseEvents.prescriptionId, prescriptionId), eq(doseEvents.status, "pending"), gt(doseEvents.scheduledAt, now))),
  ]);
}
