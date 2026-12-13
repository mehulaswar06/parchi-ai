import { NextResponse, type NextRequest } from "next/server";

/**
 * Service role gate. The Round 3 webhook is deployed as its own public Cloud Run service with
 * PARCHI_SERVICE_ROLE=whatsapp-webhook: on that service EVERY route except the Meta webhook returns 404,
 * so no app page, doctor data API, AI/voice endpoint or worker endpoint is exposed there.
 *
 * There is no doctor login (removed 2026-12-13 by product decision): on the main service every page and API is
 * reachable without a session. Routes keep their own protections (signed provider callbacks, worker token,
 * signed audio tokens, consent and allow-list checks, rate limits, and the patient's PIN on calls).
 */
const WEBHOOK_ONLY_PATHS = new Set(["/api/webhooks/whatsapp"]);

export async function proxy(req: NextRequest) {
  if (process.env.PARCHI_SERVICE_ROLE === "whatsapp-webhook" && !WEBHOOK_ONLY_PATHS.has(req.nextUrl.pathname)) {
    return new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
  }
  return NextResponse.next();
}

export const config = { matcher: "/:path*" };
