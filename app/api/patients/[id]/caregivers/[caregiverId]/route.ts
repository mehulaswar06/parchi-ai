import { NextResponse } from "next/server";
import { PatientIdSchema } from "@/lib/caregivers";
import { isDbConfigured } from "@/lib/db/client";
import { removeCaregiver } from "@/lib/db/caregivers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "cache-control": "no-store" };

/** Doctor-only. Soft-removes the caregiver: their number stops verifying immediately. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string; caregiverId: string }> }) {
  if (!isDbConfigured()) return NextResponse.json({ error: "Database is not configured.", code: "no_db" }, { status: 503, headers });
  const p = await ctx.params;
  const id = PatientIdSchema.safeParse(p.id), cg = PatientIdSchema.safeParse(p.caregiverId);
  if (!id.success || !cg.success) return NextResponse.json({ error: "Invalid id.", code: "bad_request" }, { status: 400, headers });
  const ok = await removeCaregiver(id.data, cg.data);
  return ok ? NextResponse.json({ removed: true }, { headers }) : NextResponse.json({ error: "Caregiver not found.", code: "not_found" }, { status: 404, headers });
}
