import { NextResponse } from "next/server";
import { z } from "zod";
import { AudioError, generateRevisionAudio } from "@/lib/db/audio";
import { isDbConfigured } from "@/lib/db/client";
import { guard } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const Body = z.object({ language: z.enum(["hi", "mr", "both"]).default("both") });

/** Doctor-only (proxy.ts gates /api/*). Generates + stores approved audio for the latest confirmed revision. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isDbConfigured()) return NextResponse.json({ error: "Database is not configured.", code: "no_db" }, { status: 503 });
  const blocked = guard(req, "tts");
  if (blocked) return blocked;
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Language must be hi, mr or both.", code: "bad_request" }, { status: 400 });
  try {
    const langs = parsed.data.language === "both" ? (["hi", "mr"] as const) : ([parsed.data.language] as const);
    const r = await generateRevisionAudio(id, [...langs]);
    return NextResponse.json(r, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof AudioError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    console.warn(`[audio] generate failed: ${(e as Error).name}`);
    return NextResponse.json({ error: "Audio generation failed.", code: "internal" }, { status: 500 });
  }
}
