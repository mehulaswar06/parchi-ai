import { NextResponse } from "next/server";
import { getCallConfig } from "@/lib/calls/config";

export const dynamic = "force-dynamic";

/** Whether real follow-up calls are available. Never returns secrets or numbers. */
export function GET() {
  const c = getCallConfig();
  return NextResponse.json({ enabled: c.enabled, flag: c.flag, configured: c.configured }, { headers: { "cache-control": "no-store" } });
}
