import { NextResponse } from "next/server";
import { getDataConfig, hasSession } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public: reports the data mode only (never any records). */
export async function GET(req: Request) {
  const c = getDataConfig();
  return NextResponse.json(
    {
      mode: c.mode,
      persistent: c.mode === "postgres",
      environment: c.mode === "postgres" ? c.environment : null,
      synthetic: true,
      authorized: c.mode === "postgres" && hasSession(req),
      misconfigured: c.requested === "postgres" && c.mode !== "postgres",
    },
    { headers: { "cache-control": "no-store" } },
  );
}
