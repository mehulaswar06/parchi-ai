import { NextResponse } from "next/server";
import { isDbConfigured } from "@/lib/db/client";
import { getPatientActivity } from "@/lib/db/activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "cache-control": "no-store" };

/** Doctor-only (proxy.ts gates /api/*). Read-only per-patient activity: calls + timelines, inbound access sessions, assistance requests, dose adherence. No numbers, codes, hashes or call SIDs. */
export async function GET(req: Request) {
  const patientId = new URL(req.url).searchParams.get("patientId") ?? "";
  if (!patientId || patientId.length > 200) return NextResponse.json({ error: "A patientId is required.", code: "bad_request" }, { status: 400, headers: noStore });
  if (!isDbConfigured()) return NextResponse.json({ error: "Activity needs the database, which is not configured on this server.", code: "not_configured" }, { status: 503, headers: noStore });
  try {
    return NextResponse.json(await getPatientActivity(patientId), { headers: noStore });
  } catch (e) {
    console.warn(`[activity] error: ${(e as Error).name}`);
    return NextResponse.json({ error: "Could not load activity.", code: "server_error" }, { status: 500, headers: noStore });
  }
}
