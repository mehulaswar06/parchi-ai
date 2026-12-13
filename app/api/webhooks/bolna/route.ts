import { NextResponse } from "next/server";
import { bolnaWebhookAuthorized, parseBolnaPayload } from "@/lib/calls/bolnaPayload";
import { isDbConfigured } from "@/lib/db/client";
import { recordBolnaWebhook } from "@/lib/db/calls";
import { processBolnaFollowUpEnd } from "@/lib/calls/bolnaFollowUp";
import { raiseFollowUpAssistance } from "@/lib/db/followUps";
import { processBolnaReminderEnd } from "@/lib/calls/bolnaReminder";
import { getDataConfig, getRepositories } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "cache-control": "no-store" };
const MAX_BODY = 512_000;

/**
 * Bolna execution webhook (status changes + call end). Self-authenticated (proxy.ts lets /api/webhooks/* through):
 * set BOLNA_WEBHOOK_SECRET (>= 24 chars) and configure the same value in Bolna as a custom header `Authorization: Bearer <secret>`,
 * or append `?token=<secret>` to the webhook URL. Idempotent per execution id; duplicates return 200 and change nothing.
 * Responds 200 for unknown executions so Bolna does not retry forever.
 */
export async function POST(req: Request) {
  const secret = process.env.BOLNA_WEBHOOK_SECRET?.trim() ?? "";
  if (secret.length < 24) return NextResponse.json({ error: "Webhook is not configured.", code: "not_configured" }, { status: 503, headers: noStore });
  if (!bolnaWebhookAuthorized(secret, req.headers.get("authorization"), new URL(req.url).searchParams.get("token")))
    return NextResponse.json({ error: "Unauthorized.", code: "unauthorized" }, { status: 401, headers: noStore });
  if (!isDbConfigured()) return NextResponse.json({ error: "Database not configured.", code: "not_configured" }, { status: 503, headers: noStore });
  const raw = await req.text().catch(() => "");
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "Payload too large.", code: "too_large" }, { status: 413, headers: noStore });
  let body: unknown = null;
  try { body = JSON.parse(raw); } catch { /* handled below */ }
  const p = parseBolnaPayload(body);
  if (!p) return NextResponse.json({ error: "Not a Bolna execution payload.", code: "bad_request" }, { status: 400, headers: noStore });
  try {
    let result: string = await recordBolnaWebhook(p);
    // Not a doctor-started follow-up call: it may be a dose-reminder call (dispatch attempt keyed by the execution id).
    if (result === "unknown_call" && getDataConfig().mode === "postgres") {
      const repos = getRepositories();
      result = `reminder_${await processBolnaReminderEnd(repos, p)}`;
      if (result === "reminder_unknown_attempt") { // not a dose reminder: it may be an end-of-course follow-up call
        const f = await processBolnaFollowUpEnd(repos, p);
        result = `followup_${f.result}`;
        if (f.followUp?.status === "needs_doctor") await raiseFollowUpAssistance(repos, f.followUp.id).catch(() => undefined); // worker sweep retries
      }
    }
    return NextResponse.json({ ok: true, result }, { headers: noStore });
  } catch (e) {
    console.warn(`[bolna] webhook error: ${(e as Error).name}`);
    return NextResponse.json({ error: "Could not record the call.", code: "server_error" }, { status: 500, headers: noStore });
  }
}
