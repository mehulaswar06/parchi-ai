import { NextResponse } from "next/server";
import { z } from "zod";
import { SESSION_COOKIE, SESSION_TTL_S, configuredPasscode, createSessionToken, passcodeMatches } from "@/lib/auth/session";
import { guard } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ passcode: z.string().min(1).max(200) });
const headers = { "cache-control": "no-store" };

export async function POST(req: Request) {
  const blocked = guard(req, "login");
  if (blocked) return blocked;
  if (!configuredPasscode())
    return NextResponse.json({ error: "Doctor login is not configured on this server.", code: "not_configured" }, { status: 503, headers });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !(await passcodeMatches(parsed.data.passcode)))
    return NextResponse.json({ error: "Incorrect passcode.", code: "invalid_passcode" }, { status: 401, headers });

  const token = await createSessionToken();
  if (!token) return NextResponse.json({ error: "Could not start a session.", code: "session_error" }, { status: 500, headers });
  const res = NextResponse.json({ ok: true }, { headers });
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: SESSION_TTL_S });
  return res;
}
