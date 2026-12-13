import { NextResponse } from "next/server";
import { bolnaWebhookAuthorized } from "@/lib/calls/bolnaPayload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "cache-control": "no-store" };
const MAX_BODY = 512_000;
const KEEP = 50;

/**
 * DEBUG-ONLY Bolna log viewer. Enabled only when BOLNA_LOG_ENABLED=1 (never enable in production).
 * Auth = the same secret as the real webhook: BOLNA_WEBHOOK_SECRET (>= 24 chars), sent as `Authorization: Bearer <secret>`
 * or `?token=<secret>`.
 *   POST <base>/api/webhooks/bolna/log   Bolna sends events here; the last KEEP events are kept in memory.
 *   GET  <base>/api/webhooks/bolna/log   View them. Add `&full=1` to include transcripts and tool results.
 * Console lines never include transcripts or tool results (health data). Only `full=1` responses carry them.
 * The buffer is per server instance and is lost on restart.
 */
type Entry = { at: string; raw: unknown };
const buffer: Entry[] = [];

function enabled(): boolean {
  return process.env.BOLNA_LOG_ENABLED === "1";
}

function authorized(req: Request): boolean {
  const secret = process.env.BOLNA_WEBHOOK_SECRET?.trim() ?? "";
  if (secret.length < 24) return false;
  return bolnaWebhookAuthorized(secret, req.headers.get("authorization"), new URL(req.url).searchParams.get("token"));
}

/** Keys that identify an event without health text. */
function summarize(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object") return { type: typeof body };
  const b = body as Record<string, unknown>;
  const data = (b.data && typeof b.data === "object" ? b.data : b) as Record<string, unknown>;
  const toolCalls = Array.isArray(data.tool_calls) ? data.tool_calls : Array.isArray(data.function_calls) ? data.function_calls : [];
  return {
    event: b.event ?? b.type ?? null,
    execution_id: data.id ?? data.execution_id ?? null,
    status: data.status ?? null,
    answered_by_voice_mail: data.answered_by_voice_mail ?? null,
    keys: Object.keys(data),
    tool_calls: toolCalls.map((t) => {
      const c = (t ?? {}) as Record<string, unknown>;
      return { name: c.name ?? c.function_name ?? null, status: c.status ?? null };
    }),
  };
}

export async function POST(req: Request) {
  if (!enabled()) return new NextResponse(null, { status: 404 });
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized.", code: "unauthorized" }, { status: 401, headers: noStore });
  const raw = await req.text().catch(() => "");
  if (raw.length > MAX_BODY) return NextResponse.json({ error: "Payload too large.", code: "too_large" }, { status: 413, headers: noStore });
  let body: unknown = null;
  try { body = JSON.parse(raw); } catch { body = { non_json: raw.length } }
  buffer.push({ at: new Date().toISOString(), raw: body });
  if (buffer.length > KEEP) buffer.splice(0, buffer.length - KEEP);
  console.log(`[bolna-log] ${JSON.stringify(summarize(body))}`);
  return NextResponse.json({ ok: true }, { headers: noStore });
}

export async function GET(req: Request) {
  if (!enabled()) return new NextResponse(null, { status: 404 });
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized.", code: "unauthorized" }, { status: 401, headers: noStore });
  const full = new URL(req.url).searchParams.get("full") === "1";
  return NextResponse.json(
    {
      count: buffer.length,
      events: buffer.map((e) => ({ at: e.at, ...(full ? { raw: e.raw } : { summary: summarize(e.raw) }) })),
    },
    { headers: noStore },
  );
}
