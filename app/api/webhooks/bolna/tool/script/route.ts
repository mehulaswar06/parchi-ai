import { NextResponse } from "next/server";
import { accessCodeSecret, hashAccessCode } from "@/lib/confirm";
import { bolnaToolAuthorized, parseToolInput, releaseScript, type ToolDeps } from "@/lib/calls/bolnaTool";
import { getBolnaToolCall } from "@/lib/db/calls";
import { getLatestConfirmedRevision } from "@/lib/db/audio";
import { isDbConfigured } from "@/lib/db/client";
import { accessLookups } from "@/lib/db/access";
import { callFailures, lookupCode, recentFailures, recordAccessEvent } from "@/lib/db/inbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "cache-control": "no-store" };

/**
 * Bolna custom function "get_approved_script": the ONLY way the voice agent receives health text. Self-authenticated
 * (proxy.ts lets /api/webhooks/* through): BOLNA_TOOL_SECRET (>= 24 chars) sent as the function's api_token (`Bearer <secret>`)
 * or an `X-Api-Secret` header. Params: call_key, pin, optional language / caller_number (POST JSON body or GET query).
 * Business denials return 200 {status:"denied"} so the agent can speak them; only bad auth / config uses non-200.
 * The PIN is never logged.
 */
async function handle(req: Request, params: unknown) {
  const secret = process.env.BOLNA_TOOL_SECRET?.trim() ?? "";
  if (secret.length < 24) return NextResponse.json({ error: "Tool is not configured.", code: "not_configured" }, { status: 503, headers: noStore });
  if (!bolnaToolAuthorized(secret, req.headers.get("authorization"), req.headers.get("x-api-secret")))
    return NextResponse.json({ error: "Unauthorized.", code: "unauthorized" }, { status: 401, headers: noStore });
  const codeSecret = accessCodeSecret();
  if (!isDbConfigured() || !codeSecret) return NextResponse.json({ error: "Not configured.", code: "not_configured" }, { status: 503, headers: noStore });
  const input = parseToolInput(params);
  if (!input) return NextResponse.json({ status: "denied", reason: "bad_request", message: "The request was not understood. Ask the patient to say the six digit code again." }, { headers: noStore });
  const deps: ToolDeps = {
    getCall: getBolnaToolCall, ...accessLookups, lookupCode, recentFailures, callFailures, recordAccessEvent,
    hashCode: (c) => hashAccessCode(c, codeSecret), callerSecret: codeSecret,
    getScript: async (prescriptionId, revisionId, lang) => {
      const rev = await getLatestConfirmedRevision(prescriptionId);
      if (!rev || rev.id !== revisionId) return null;
      const t = (rev.snapshot as { scripts?: Record<string, { speech?: string }> } | undefined)?.scripts?.[lang]?.speech;
      return typeof t === "string" && t.trim() ? t.trim() : null;
    },
  };
  try {
    return NextResponse.json(await releaseScript(deps, input), { headers: noStore });
  } catch (e) {
    console.warn(`[bolna] script tool error: ${(e as Error).name}`); // never the body: it holds the PIN
    return NextResponse.json({ status: "denied", reason: "unavailable", message: "This service is not available. Thank the patient and end the call." }, { headers: noStore });
  }
}

export async function POST(req: Request) {
  return handle(req, await req.json().catch(() => null));
}
export async function GET(req: Request) {
  return handle(req, Object.fromEntries(new URL(req.url).searchParams));
}
