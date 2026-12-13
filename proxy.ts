import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth/session";

/**
 * 1. Service role gate. The Round 3 webhook is deployed as its own public Cloud Run service with
 *    PARCHI_SERVICE_ROLE=whatsapp-webhook: on that service EVERY route except the Meta webhook returns 404,
 *    so no app page, doctor data API, AI/voice endpoint or worker endpoint is exposed there.
 * 2. Doctor login gate. Everything is default-deny: app pages redirect to /login, doctor APIs return 401, unless
 *    the route is public or authenticates itself (provider signature, signed token, bearer token, own session).
 */
const WEBHOOK_ONLY_PATHS = new Set(["/api/webhooks/whatsapp"]);

const PUBLIC_PAGES = new Set(["/", "/login"]);
/** Prefixes whose routes verify their own credentials (Twilio/Meta signatures, signed tokens, bearer token, data session). */
const SELF_AUTH_PREFIXES = [
  "/api/auth/", "/api/audio/", "/api/whatsapp/media/", "/api/whatsapp/twilio-inbound", "/api/whatsapp/twilio-status",
  "/api/inbound/", "/api/webhooks/", "/api/worker/", "/api/data/",
];
/** Twilio call webhooks (signature-checked). /api/calls/start and /api/calls/remind stay doctor-only. */
const PUBLIC_CALL_PATHS = new Set(["/api/calls/gather", "/api/calls/result", "/api/calls/twiml", "/api/calls/remind-gather", "/api/calls/remind-twiml"]);

const isPublic = (p: string) => PUBLIC_PAGES.has(p) || PUBLIC_CALL_PATHS.has(p) || SELF_AUTH_PREFIXES.some((x) => p.startsWith(x));

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (process.env.PARCHI_SERVICE_ROLE === "whatsapp-webhook") {
    if (!WEBHOOK_ONLY_PATHS.has(path)) return new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
    return NextResponse.next();
  }
  if (isPublic(path)) return NextResponse.next();

  if (await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  if (path.startsWith("/api/")) return NextResponse.json({ error: "Doctor login required." }, { status: 401, headers: { "cache-control": "no-store" } });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = path === "/dashboard" ? "" : `?next=${encodeURIComponent(path + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

// Skip Next internals and static files (anything with a file extension, e.g. /icon.svg).
export const config = { matcher: ["/((?!_next/|.*\\.[a-zA-Z0-9]+$).*)"] };
