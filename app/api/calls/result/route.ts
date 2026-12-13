import { NextResponse } from "next/server";
import { UNANSWERED_STATUSES } from "@/lib/calls/flow";
import { verifiedTwilioRequest } from "@/lib/calls/verify";
import { getCallContext, getCallStatus, pollTwilioStatus, recordTwilioStatus } from "@/lib/db/calls";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET, polled by the follow-ups page: stage + whether assistance was requested. Never returns numbers, secrets or key presses. */
export async function GET(req: Request) {
  try {
    const k = new URL(req.url).searchParams.get("k") ?? "";
    // Doctor-session only (proxy.ts exempts just the Twilio POST). Throttled server-side; trial accounts have no StatusCallback.
    if (process.env.PARCHI_ENABLE_CALLS === "true") await pollTwilioStatus(k);
    const s = await getCallStatus(k);
    if (!s) return NextResponse.json({ error: "Unknown call", code: "unknown" }, { status: 404 });
    return NextResponse.json({ stage: s.stage, assistance: s.assistance, playbackCompleted: s.playbackCompleted, rxId: s.prescriptionId }, { headers: { "cache-control": "no-store" } });
  } catch { return NextResponse.json({ error: "Unavailable", code: "unavailable" }, { status: 503 }); }
}

/**
 * POST = Twilio status callback (only sent when PARCHI_CALLS_STATUS_CALLBACK=true). Signature-checked.
 * A call that ended without being answered/confirmed is logged as no_response; one that ended after a confirm becomes done.
 */
export async function POST(req: Request) {
  if (process.env.PARCHI_ENABLE_CALLS !== "true") return new Response("Calls are not enabled on this server.", { status: 503 });
  const { ok, params } = await verifiedTwilioRequest(req);
  if (!ok) return new Response("Bad signature", { status: 401 });
  const key = new URL(req.url).searchParams.get("k") ?? "";
  const status = params.get("CallStatus") ?? "";
  try {
    const call = await getCallContext(key);
    if (!call || (call.callSid && call.callSid !== params.get("CallSid"))) return new Response(null, { status: 204 });
    const rawDuration = params.get("CallDuration");
    const duration = rawDuration && /^\d+$/.test(rawDuration) ? Math.min(86400, Number(rawDuration)) : null;
    if (UNANSWERED_STATUSES.includes(status) || status === "completed") await recordTwilioStatus(key, status, { duration });
  } catch (e) { console.warn(`[calls] status callback error: ${(e as Error).name}`); }
  return new Response(null, { status: 204 });
}
