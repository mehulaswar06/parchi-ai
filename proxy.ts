import { NextResponse, type NextRequest } from "next/server";
import { classifyPath, gateEnabled } from "./lib/auth/gate";
import { SESSION_COOKIE, verifySessionToken } from "./lib/auth/session";

/**
 * 1. Service role gate. The Round 3 webhook is deployed as its own public Cloud Run service with
 *    PARCHI_SERVICE_ROLE=whatsapp-webhook: on that service EVERY route except the Meta webhook returns 404,
 *    so no app page, doctor data API, AI/voice endpoint or worker endpoint is exposed there.
 * 2. Doctor gate. When PARCHI_DOCTOR_PASSCODE is set, doctor pages and APIs require the signed parchi_doctor session
 *    (pages -> /login?next=…, APIs -> 401). Public paths are listed and justified in lib/auth/gate.ts.
 *    Without a passcode (keyless demo) nothing is gated.
 */
const WEBHOOK_ONLY_PATHS = new Set(["/api/webhooks/whatsapp"]);

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (process.env.PARCHI_SERVICE_ROLE === "whatsapp-webhook") {
    if (!WEBHOOK_ONLY_PATHS.has(path)) return new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
    return NextResponse.next();
  }
  if (!gateEnabled() || classifyPath(path, req.method) === "public") return NextResponse.next();
  if (await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  if (path.startsWith("/api/")) {
    return NextResponse.json({ error: "Doctor login required.", code: "unauthorized" }, { status: 401, headers: { "cache-control": "no-store" } });
  }
  const login = req.nextUrl.clone();
  login.pathname = "/login";
  login.search = `?next=${encodeURIComponent(path + req.nextUrl.search)}`;
  return NextResponse.redirect(login);
}

export const config = { matcher: "/:path*" };
