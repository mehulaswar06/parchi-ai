import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCallConfig } from "@/lib/calls/config";
import { isLang } from "@/lib/calls/flow";
import { isOpenDose, revisionIdOfDose } from "@/lib/calls/reminder";
import { CallError, placeCall } from "@/lib/calls/twilio";
import { isDbConfigured } from "@/lib/db/client";
import { createCall, logEvent, setCallSid, transition } from "@/lib/db/calls";
import { getDoseContext } from "@/lib/db/reminders";
import { guard } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * "Call reminder now" for ONE dose event. Doctor-authenticated by proxy.ts. The body is a reference only (no number, no text).
 * The dose must be open and on the latest confirmed revision (superseded -> 409); consent and the number allow-list are the
 * same checks as /api/calls/start. The reminder text is built server-side from the stored revision, after press 1.
 */
const Body = z.object({ doseEventId: z.string().min(1).max(200), consent: z.literal(true) }).strict();
const fail = (status: number, code: string, message: string) => NextResponse.json({ error: message, code }, { status });

export async function POST(req: Request) {
  const cfg = getCallConfig();
  if (!cfg.enabled) return fail(503, "disabled", "Follow-up calls are not enabled on this server.");
  if (!isDbConfigured()) return fail(503, "not_configured", "Calls need the database.");
  const blocked = guard(req, "call");
  if (blocked) return blocked;

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "bad_request", "Invalid request. A dose reference and the patient's consent are required.");
  const doseEventId = parsed.data.doseEventId;

  try {
    const ctx = await getDoseContext(doseEventId);
    if (!ctx) return fail(404, "not_found", "Dose not found.");
    if (ctx.doseStatus === "superseded" || revisionIdOfDose(doseEventId) !== ctx.currentRevisionId) return fail(409, "superseded", "This dose belongs to an older revision of the prescription and can no longer be called about.");
    if (ctx.rxStatus !== "confirmed" || !ctx.currentRevisionId) return fail(409, "not_confirmed", "Only a confirmed prescription can be called about.");
    if (!isOpenDose(ctx.doseStatus)) return fail(409, "already_recorded", "A response was already recorded for this dose.");
    if (!ctx.consent) return fail(403, "no_consent", "The patient has not consented to receive calls.");

    let to = ctx.phone.replace(/\D/g, "");
    if (to.length === 10) to = `91${to}`;
    if (!cfg.allowed.includes(to)) return fail(403, "not_allowed", "This number is not on the demo allow-list. Only configured test numbers can be called.");

    if (!isLang(ctx.language) && ctx.language) return fail(409, "unsupported_language", "Twilio reminder calls support Hindi and Marathi only.");
    const lang = isLang(ctx.language) ? ctx.language : "hi";
    const key = randomBytes(12).toString("base64url");
    await createCall({ key, prescriptionId: ctx.prescriptionId, to, started: { kind: "reminder", doseEventId, revisionId: ctx.currentRevisionId, language: lang } });
    try {
      const callSid = await placeCall(to, `${cfg.baseUrl}/api/calls/remind-twiml?k=${encodeURIComponent(key)}`, { statusCallbackUrl: `${cfg.baseUrl}/api/calls/result?k=${encodeURIComponent(key)}` });
      await setCallSid(key, callSid);
      return NextResponse.json({ ok: true, key }, { headers: { "cache-control": "no-store" } });
    } catch (e) {
      await transition(key, ["queued"], "failed").catch(() => false);
      await logEvent(key, "failed", { code: e instanceof CallError ? e.code : (e as Error).name }).catch(() => undefined);
      if (e instanceof CallError) { console.warn(`[calls] remind failed code=${e.code}`); return fail(e.status, "provider_error", e.message); }
      const name = (e as Error).name;
      if (name === "TimeoutError" || name === "AbortError") return fail(504, "timeout", "Twilio took too long to respond. Try again.");
      return fail(502, "network", "Could not reach Twilio.");
    }
  } catch (e) {
    console.warn(`[calls] remind error: ${(e as Error).name}`);
    return fail(500, "server_error", "Could not start the reminder call.");
  }
}
