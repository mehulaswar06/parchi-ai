import { NextResponse } from "next/server";
import { z } from "zod";
import { isDbConfigured } from "@/lib/db/client";
import { listOpenAssistance, resolveAssistance } from "@/lib/db/assistance";
import { guard } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "cache-control": "no-store" };
const notConfigured = () => NextResponse.json({ error: "Help requests need the database, which is not configured on this server.", code: "not_configured" }, { status: 503, headers: noStore });

/** Doctor-only (proxy.ts gates /api/*). Open help requests: urgent first, then longest waiting, with the call transcript. No phone numbers or recording URLs. */
export async function GET() {
  if (!isDbConfigured()) return notConfigured();
  try {
    return NextResponse.json(await listOpenAssistance(), { headers: noStore });
  } catch (e) {
    console.warn(`[assistance] list error: ${(e as Error).name}`);
    return NextResponse.json({ error: "Could not load help requests.", code: "server_error" }, { status: 500, headers: noStore });
  }
}

const Body = z.object({ id: z.string().min(1).max(200), action: z.literal("resolve") }).strict();

/** Resolve one open request. Idempotent: resolving twice answers 200 with resolved:false. */
export async function POST(req: Request) {
  if (!isDbConfigured()) return notConfigured();
  const blocked = guard(req, "data");
  if (blocked) return blocked;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request.", code: "bad_request" }, { status: 400, headers: noStore });
  try {
    return NextResponse.json({ ok: true, resolved: await resolveAssistance(parsed.data.id) }, { headers: noStore });
  } catch (e) {
    console.warn(`[assistance] resolve error: ${(e as Error).name}`);
    return NextResponse.json({ error: "Could not resolve the request.", code: "server_error" }, { status: 500, headers: noStore });
  }
}
