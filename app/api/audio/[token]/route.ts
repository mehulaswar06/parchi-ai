import { audioTokenSecret, verifyAudioToken } from "@/lib/audioToken";
import { getServableClip } from "@/lib/db/audio";
import { isDbConfigured } from "@/lib/db/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const nf = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });

/**
 * Public (Twilio/WhatsApp fetch) but token-checked. Signed expiring token, then a DB re-check that the revision is
 * still the latest AND confirmed. Any failure is a bare 404 (no detail); there is no text/TTS fallback. Token is never logged.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const secret = audioTokenSecret();
  if (!secret || !isDbConfigured()) return nf();
  const { token } = await ctx.params;
  const claims = verifyAudioToken(token, secret);
  if (!claims) return nf();
  try {
    const clip = await getServableClip(claims.rev, claims.lang, claims.av);
    if (!clip) return nf();
    return new Response(new Uint8Array(clip.data), { status: 200, headers: { "content-type": clip.mimeType, "cache-control": "no-store", "content-disposition": "inline", "x-content-type-options": "nosniff" } });
  } catch { return nf(); }
}
