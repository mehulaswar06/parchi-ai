import "server-only";
import { NextResponse } from "next/server";

/**
 * Lightweight in-memory guard for the paid-provider endpoints of the public demo.
 * Per-IP sliding minute window + a per-instance daily cap per route. On multi-instance hosts
 * (e.g. Cloud Run) the caps are per instance — an approximation suitable for a prototype.
 */
type Route = "stt" | "extract" | "correct" | "tts" | "wa" | "call" | "login" | "data" | "session";

const num = (v: string | undefined, d: number) => (v && /^\d+$/.test(v) ? parseInt(v, 10) : d);
const LIMITS: Record<Route, { perMinute: number; perDay: number }> = {
  stt: { perMinute: num(process.env.PARCHI_LIMIT_STT_PER_MIN, 6), perDay: num(process.env.PARCHI_LIMIT_STT_PER_DAY, 300) },
  extract: { perMinute: num(process.env.PARCHI_LIMIT_AI_PER_MIN, 10), perDay: num(process.env.PARCHI_LIMIT_AI_PER_DAY, 500) },
  correct: { perMinute: num(process.env.PARCHI_LIMIT_AI_PER_MIN, 10), perDay: num(process.env.PARCHI_LIMIT_AI_PER_DAY, 500) },
  tts: { perMinute: num(process.env.PARCHI_LIMIT_TTS_PER_MIN, 3), perDay: num(process.env.PARCHI_LIMIT_TTS_PER_DAY, 100) },
  wa: { perMinute: num(process.env.PARCHI_LIMIT_WA_PER_MIN, 3), perDay: num(process.env.PARCHI_LIMIT_WA_PER_DAY, 50) },
  login: { perMinute: num(process.env.PARCHI_LIMIT_LOGIN_PER_MIN, 5), perDay: num(process.env.PARCHI_LIMIT_LOGIN_PER_DAY, 500) },
  call: { perMinute: num(process.env.PARCHI_LIMIT_CALL_PER_MIN, 2), perDay: num(process.env.PARCHI_LIMIT_CALL_PER_DAY, 10) },
  // Persistent demo data: generous for normal editing, bounded for abuse. Session attempts are tightly limited.
  data: { perMinute: num(process.env.PARCHI_LIMIT_DATA_PER_MIN, 240), perDay: num(process.env.PARCHI_LIMIT_DATA_PER_DAY, 50_000) },
  session: { perMinute: 5, perDay: 2_000 },
};

const hits = new Map<string, number[]>(); // `${route}:${ip}` -> timestamps (ms) within the last minute
const daily = new Map<Route, { day: string; count: number }>();

function clientIp(req: Request) {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] || req.headers.get("x-real-ip") || "local").trim().slice(0, 64);
}

/** Browser requests from another site are refused (simple CSRF / hot-linking guard). */
export function crossSite(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") === "cross-site";
  try { return new URL(origin).host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host")); } catch { return true; }
}

/** Returns a 403/429 response to send, or null if the request may proceed. */
export function guard(req: Request, route: Route): NextResponse | null {
  if (crossSite(req)) return NextResponse.json({ error: "Cross-site requests are not allowed.", code: "forbidden" }, { status: 403 });

  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const d = daily.get(route);
  const used = d && d.day === today ? d.count : 0;
  if (used >= LIMITS[route].perDay)
    return NextResponse.json({ error: "The public demo's daily limit for this feature has been reached. The keyless sample and local parser still work.", code: "daily_limit" }, { status: 429 });

  const key = `${route}:${clientIp(req)}`;
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= LIMITS[route].perMinute) {
    const retry = Math.ceil((60_000 - (now - recent[0])) / 1000);
    return NextResponse.json({ error: `Too many requests. Please wait ${retry}s and try again.`, code: "rate_limited" }, { status: 429, headers: { "retry-after": String(retry) } });
  }
  recent.push(now);
  hits.set(key, recent);
  daily.set(route, { day: today, count: used + 1 });
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < 60_000)) hits.delete(k); // bound memory
  return null;
}
