import { NextResponse } from "next/server";
import { isDbConfigured } from "@/lib/db/client";
import { getAssistanceRecordingUrl } from "@/lib/db/assistance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Doctor-only (proxy.ts gates /api/*). Redirects to the stored call recording so the URL never sits in the page data. */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const notFound = () => NextResponse.json({ error: "No recording for this request.", code: "not_found" }, { status: 404, headers: { "cache-control": "no-store" } });
  if (!id || id.length > 200 || !isDbConfigured()) return notFound();
  try {
    const url = await getAssistanceRecordingUrl(id);
    return url ? NextResponse.redirect(url, { status: 302, headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" } }) : notFound();
  } catch (e) {
    console.warn(`[assistance] recording error: ${(e as Error).name}`);
    return notFound();
  }
}
