import { NextResponse } from "next/server";
import { isDbConfigured } from "@/lib/db/client";
import { reopenPrescription } from "@/lib/db/reopen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Doctor-only (proxy.ts). Takes a confirmed prescription out of patient-facing use while it is edited. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isDbConfigured()) return NextResponse.json({ reopened: false, code: "no_db" }, { status: 503 });
  const { id } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return NextResponse.json({ error: "Bad id.", code: "bad_request" }, { status: 400 });
  try {
    return NextResponse.json(await reopenPrescription(id), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.warn(`[reopen] failed: ${(e as Error).name}`);
    return NextResponse.json({ error: "Reopen failed.", code: "internal" }, { status: 500 });
  }
}
