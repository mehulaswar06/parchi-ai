import { NextResponse } from "next/server";
import { z } from "zod";
import { LANGUAGE_CODES } from "@/lib/languages";
import { AudioError, ensureRevisionAudio, generateRevisionAudio } from "@/lib/db/audio";
import { isDbConfigured } from "@/lib/db/client";
import { guard } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const Body = z.object({ language: z.enum([...LANGUAGE_CODES, "both", "all"]).default("both"), force: z.boolean().default(false) });

/** Doctor-only (proxy.ts gates /api/*). Generates + stores approved audio for the latest confirmed revision. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isDbConfigured()) return NextResponse.json({ error: "Database is not configured.", code: "no_db" }, { status: 503 });
  const blocked = guard(req, "tts");
  if (blocked) return blocked;
  const { id } = await ctx.params;
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: `Language must be one of ${LANGUAGE_CODES.join(", ")}, both (hi+mr) or all.`, code: "bad_request" }, { status: 400 });
  try {
    // "both" is the original Hindi+Marathi pair; "all" is every registry language.
    const l = parsed.data.language;
    const langs = l === "both" ? (["hi", "mr"] as const) : l === "all" ? LANGUAGE_CODES : ([l] as const);
    // Default: cache-or-generate (a clip pinned to the current script text is reused). force:true always stores a new audioVersion.
    if (!parsed.data.force) {
      const clips = [];
      for (const language of langs) clips.push(await ensureRevisionAudio(id, language));
      return NextResponse.json({ revisionId: clips[0].revisionId, clips: clips.map((c) => ({ language: c.language, audioVersion: c.audioVersion, cached: c.cached })) }, { headers: { "cache-control": "no-store" } });
    }
    const r = await generateRevisionAudio(id, [...langs]);
    return NextResponse.json(r, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof AudioError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
    console.warn(`[audio] generate failed: ${(e as Error).name}`);
    return NextResponse.json({ error: "Audio generation failed.", code: "internal" }, { status: 500 });
  }
}
