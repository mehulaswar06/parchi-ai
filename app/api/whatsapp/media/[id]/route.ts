import { getMedia } from "@/lib/whatsapp/media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Serves a short-lived attachment (PDF / MP3) to Twilio by unguessable id. Not rate-limited: Twilio fetches it server-side. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const m = /^[A-Za-z0-9_-]{8,32}$/.test(id) ? getMedia(id) : null;
  if (!m) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(m.bytes), { status: 200, headers: { "content-type": m.mime, "cache-control": "no-store", "content-disposition": "inline" } });
}
