import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { accessCodeSecret, hashAccessCode } from "../confirm";
import { getDb } from "../db/client";
import { lookupCode } from "../db/inbound";
import { callEvents } from "../db/schema";
import { codeStatus } from "../inbound/flow";

/**
 * True only if `pin` is the active (unexpired, unrevoked) access code of this call's own approved revision, and that
 * revision is still the prescription's current one. The PIN is compared by keyed hash and never stored or logged.
 */
export async function pinMatchesCall(prescriptionId: string, startedRevisionId: string | null, pin: string | null): Promise<boolean> {
  const secret = accessCodeSecret();
  if (!secret || !startedRevisionId || !pin || !/^\d{6}$/.test(pin)) return false;
  const row = await lookupCode(hashAccessCode(pin, secret));
  return !!row && row.current && row.prescriptionId === prescriptionId && row.revisionId === startedRevisionId && codeStatus(row) === "ok";
}

/** PIN events already logged for one call: wrong full codes ("pin_failed") or incomplete entries ("pin_incomplete"). */
export async function pinFailures(callKey: string, type: "pin_failed" | "pin_incomplete" = "pin_failed"): Promise<number> {
  const [r] = await getDb().select({ n: sql<number>`count(*)::int` }).from(callEvents).where(and(eq(callEvents.callKey, callKey), eq(callEvents.type, type)));
  return r?.n ?? 0;
}
