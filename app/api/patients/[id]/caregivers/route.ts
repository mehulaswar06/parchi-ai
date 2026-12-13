import { NextResponse } from "next/server";
import { CaregiverInputSchema, PatientIdSchema } from "@/lib/caregivers";
import { isDbConfigured } from "@/lib/db/client";
import { CaregiverError, addCaregiver, listCaregivers } from "@/lib/db/caregivers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "cache-control": "no-store" };
const fail = (status: number, error: string, code: string) => NextResponse.json({ error, code }, { status, headers });

/** Doctor-only (proxy.ts gates /api/*). Caregivers who may receive this patient's prescription (with consent + PIN). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isDbConfigured()) return fail(503, "Database is not configured.", "no_db");
  const id = PatientIdSchema.safeParse((await ctx.params).id);
  if (!id.success) return fail(400, "Invalid patient id.", "bad_request");
  return NextResponse.json({ caregivers: await listCaregivers(id.data) }, { headers });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isDbConfigured()) return fail(503, "Database is not configured.", "no_db");
  const id = PatientIdSchema.safeParse((await ctx.params).id);
  if (!id.success) return fail(400, "Invalid patient id.", "bad_request");
  const body = CaregiverInputSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return fail(400, body.error.issues[0]?.message ?? "Invalid caregiver.", "bad_request");
  try {
    return NextResponse.json({ caregiver: await addCaregiver(id.data, body.data) }, { status: 201, headers });
  } catch (e) {
    if (e instanceof CaregiverError) return fail(e.status, e.message, e.code);
    console.warn(`[caregivers] add failed: ${(e as Error).name}`);
    return fail(500, "Could not save the caregiver.", "internal");
  }
}
