import { NextResponse } from "next/server";
import { isDbConfigured } from "@/lib/db/client";
import { getOrCreatePatientCode, isPatientId } from "@/lib/db/patientCodes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The patient's permanent 6-digit call code, created on first request (shown on the profile and prescription pages). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!isPatientId(id)) return NextResponse.json({ error: "Invalid patient.", code: "bad_request" }, { status: 400 });
  if (!isDbConfigured()) return NextResponse.json({ error: "Patient codes need the database.", code: "not_configured" }, { status: 503 });
  try {
    return NextResponse.json({ code: await getOrCreatePatientCode(id) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.warn(`[patients] code error: ${(e as Error).name}`);
    return NextResponse.json({ error: "Could not load the patient code.", code: "server_error" }, { status: 500 });
  }
}
