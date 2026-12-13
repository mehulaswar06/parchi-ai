import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getStartContext } from "../db/calls";
import { getDb } from "../db/client";
import { patientCodeMatches } from "../db/patientCodes";
import { callEvents } from "../db/schema";

/**
 * True only if `pin` is the patient's permanent call code (shown on their profile) AND the prescription is still
 * confirmed with the same current approved revision the call started with. The code is never logged.
 */
export async function pinMatchesCall(prescriptionId: string, startedRevisionId: string | null, pin: string | null): Promise<boolean> {
  if (!startedRevisionId || !pin || !/^\d{6}$/.test(pin)) return false;
  const ctx = await getStartContext(prescriptionId);
  if (!ctx || ctx.status !== "confirmed" || ctx.currentRevisionId !== startedRevisionId) return false;
  return patientCodeMatches(ctx.patientId, pin);
}

/** PIN events already logged for one call: wrong full codes ("pin_failed") or incomplete entries ("pin_incomplete"). */
export async function pinFailures(callKey: string, type: "pin_failed" | "pin_incomplete" = "pin_failed"): Promise<number> {
  const [r] = await getDb().select({ n: sql<number>`count(*)::int` }).from(callEvents).where(and(eq(callEvents.callKey, callKey), eq(callEvents.type, type)));
  return r?.n ?? 0;
}
