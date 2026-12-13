import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { audioTokenSecret } from "@/lib/audioToken";
import { getCallConfig } from "@/lib/calls/config";
import { isLang } from "@/lib/calls/flow";
import { isLanguage } from "@/lib/languages";
import { placeBolnaCall } from "@/lib/calls/bolna";
import { CallError, placeCall } from "@/lib/calls/twilio";
import { getLatestConfirmedRevision, latestAudioVersion } from "@/lib/db/audio";
import { isDbConfigured } from "@/lib/db/client";
import { createCall, getStartContext, logEvent, setCallSid, transition } from "@/lib/db/calls";
import { guard } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Places the outbound call for a confirmed prescription. Doctor-authenticated by proxy.ts. The body is a REFERENCE only:
 * no phone number, name or text from the client. The number comes from the stored patient row, must be allow-listed, and
 * the patient's recorded consent must be true (the doctor's attestation in the body is required as well).
 */
const Body = z.object({
  prescriptionId: z.string().min(1).max(64),
  revisionId: z.string().min(1).max(64).optional(), // optional guard: must still be the live revision
  consent: z.literal(true),
}).strict();
const fail = (status: number, code: string, message: string) => NextResponse.json({ error: message, code }, { status });

export async function POST(req: Request) {
  const cfg = getCallConfig();
  if (!cfg.enabled) return fail(503, "disabled", "Follow-up calls are not enabled on this server. Use the simulation instead.");
  if (!isDbConfigured() || !audioTokenSecret()) return fail(503, "not_configured", "Calls need the database and the audio signing secret.");
  const blocked = guard(req, "call");
  if (blocked) return blocked;

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "bad_request", "Invalid request. A prescription reference and the patient's consent are required.");

  try {
    const ctx = await getStartContext(parsed.data.prescriptionId);
    if (!ctx) return fail(404, "not_found", "Prescription not found. Confirm it first.");
    if (ctx.status !== "confirmed" || !ctx.currentRevisionId) return fail(409, "not_confirmed", "Only a confirmed prescription can be called about.");
    if (parsed.data.revisionId && parsed.data.revisionId !== ctx.currentRevisionId) return fail(409, "stale_revision", "That revision is no longer the latest. Reload and try again.");
    if (!ctx.consent) return fail(403, "no_consent", "The patient has not consented to receive calls.");

    // Stored numbers may lack the country code; a bare 10-digit number is treated as Indian (+91).
    let to = ctx.phone.replace(/\D/g, "");
    if (to.length === 10) to = `91${to}`;
    if (!cfg.allowed.includes(to)) return fail(403, "not_allowed", "This number is not on the demo allow-list. Only configured test numbers can be called.");

    const lang = isLanguage(ctx.language) ? ctx.language : "hi";
    // The Twilio phone menu only has Hindi/Marathi wording; Kannada and English go through the Bolna agent.
    if (cfg.provider !== "bolna" && !isLang(lang)) return fail(409, "unsupported_language", "Twilio follow-up calls support Hindi and Marathi only. Use the Bolna call provider for this patient's language.");
    // Twilio plays pre-generated approved audio; a Bolna agent fetches the approved script itself after the PIN check, so no clip is needed.
    const bolna = cfg.provider === "bolna";
    if (!bolna && (await latestAudioVersion(ctx.currentRevisionId, lang)) === null) return fail(409, "no_audio", "Generate the approved audio for this revision first.");
    if (bolna) { // the script itself is NOT sent at dial time: the agent fetches it from the PIN-gated tool (lib/calls/bolnaTool.ts)
      const rev = await getLatestConfirmedRevision(parsed.data.prescriptionId);
      const hasScript = !!((rev?.snapshot as { scripts?: Record<string, { speech?: string }> } | undefined)?.scripts?.[lang]?.speech ?? "").trim();
      if (!hasScript) return fail(409, "no_script", "This revision has no approved patient script.");
    }

    const key = randomBytes(12).toString("base64url");
    await createCall({ key, prescriptionId: parsed.data.prescriptionId, to, started: { revisionId: ctx.currentRevisionId, language: lang } });
    try {
      const callSid = bolna
        ? await placeBolnaCall(to, { language: lang, call_key: key })
        : await placeCall(to, `${cfg.baseUrl}/api/calls/twiml?k=${encodeURIComponent(key)}`, { statusCallbackUrl: `${cfg.baseUrl}/api/calls/result?k=${encodeURIComponent(key)}` });
      await setCallSid(key, callSid);
      return NextResponse.json({ ok: true, key }, { headers: { "cache-control": "no-store" } });
    } catch (e) {
      await transition(key, ["queued"], "failed").catch(() => false);
      await logEvent(key, "failed", { code: e instanceof CallError ? e.code : (e as Error).name }).catch(() => undefined);
      if (e instanceof CallError) { console.warn(`[calls] start failed code=${e.code}`); return fail(e.status, "provider_error", e.message); }
      const name = (e as Error).name;
      if (name === "TimeoutError" || name === "AbortError") return fail(504, "timeout", `${cfg.provider === "bolna" ? "Bolna" : "Twilio"} took too long to respond. Try again.`);
      console.warn(`[calls] network failure: ${name}`);
      return fail(502, "network", `Could not reach ${cfg.provider === "bolna" ? "Bolna" : "Twilio"}.`);
    }
  } catch (e) {
    console.warn(`[calls] start error: ${(e as Error).name}`);
    return fail(500, "server_error", "Could not start the call.");
  }
}
