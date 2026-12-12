import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, isDbConfigured } from "@/lib/db/client";

export const dynamic = "force-dynamic";
const headers = { "cache-control": "no-store" };

export async function GET() {
  if (!isDbConfigured()) return NextResponse.json({ ok: false, configured: false }, { status: 503, headers });
  try {
    await getDb().execute(sql`select 1`);
    return NextResponse.json({ ok: true }, { headers });
  } catch {
    return NextResponse.json({ ok: false, configured: true }, { status: 503, headers });
  }
}
