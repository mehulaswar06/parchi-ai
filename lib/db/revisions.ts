import "server-only";
import { asc, eq } from "drizzle-orm";
import { getDb } from "./client";
import { revisions } from "./schema";

// APPEND-ONLY: revisions are immutable confirmed snapshots. Only insert + select helpers
// exist on purpose; do not add update/delete (a DB trigger rejects them too).
export type NewRevision = typeof revisions.$inferInsert;

export async function insertRevision(r: NewRevision) {
  const [row] = await getDb().insert(revisions).values(r).returning();
  return row;
}
export async function getRevision(id: string) {
  const [row] = await getDb().select().from(revisions).where(eq(revisions.id, id)).limit(1);
  return row ?? null;
}
export const listRevisions = (prescriptionId: string) =>
  getDb().select().from(revisions).where(eq(revisions.prescriptionId, prescriptionId)).orderBy(asc(revisions.version));
