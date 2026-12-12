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
      persistent: c.mode === "firestore",
      environment: c.mode === "firestore" ? c.environment : null,
      synthetic: true,
      authorized: c.mode === "firestore" && hasSession(req),
      misconfigured: c.requested === "firestore" && c.mode !== "firestore",
    },
    { headers: { "cache-control": "no-store" } },
  );
}
