import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { guard } from "../rateLimit";
import { FirestoreBackend, firestoreClient } from "./backends/firestore";
import { IdSchema, SYNTHETIC_ENVIRONMENT } from "./models";
import { ParchiRepositories } from "./repository";
import type { Rejection } from "./approval";

/**
 * Data-mode configuration (server-only). Modes are explicit:
 *  - "local"     (default, keyless): data lives only in the browser's localStorage. Nothing is sent here.
 *  - "firestore" : canonical records in Firestore, behind an access-code session. Synthetic demo environment only.
 * A firestore request with missing settings is reported as misconfigured and the app stays in local mode.
 */
export function getDataConfig() {
  const requested = process.env.PARCHI_DATA_MODE?.trim() === "firestore" ? "firestore" : "local";
  const projectId = (process.env.PARCHI_FIRESTORE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || "").trim();
  const databaseId = process.env.PARCHI_FIRESTORE_DATABASE?.trim() || "(default)";
  const environment = process.env.PARCHI_DATA_ENV?.trim() || SYNTHETIC_ENVIRONMENT;
  const accessCode = process.env.PARCHI_DEMO_ACCESS_CODE ?? "";
  const sessionSecret = process.env.PARCHI_SESSION_SECRET ?? "";
  const problems: string[] = [];
  if (requested === "firestore") {
    if (!projectId) problems.push("PARCHI_FIRESTORE_PROJECT_ID is not set");
    if (accessCode.length < 8) problems.push("PARCHI_DEMO_ACCESS_CODE must be at least 8 characters");
    if (sessionSecret.length < 32) problems.push("PARCHI_SESSION_SECRET must be at least 32 characters");
    // Only clearly synthetic namespaces may be used by this prototype.
    if (!/^(demo|test)-[a-z0-9-]{1,40}$/.test(environment)) problems.push("PARCHI_DATA_ENV must start with demo- or test-");
  }
  const mode: "firestore" | "local" = requested === "firestore" && !problems.length ? "firestore" : "local";
  return { requested, mode, projectId, databaseId, environment, problems, accessCode, sessionSecret };
}

let repos: ParchiRepositories | null = null;
export function getRepositories(): ParchiRepositories {
  const cfg = getDataConfig();
  if (cfg.mode !== "firestore") throw new Error("Firestore data mode is not enabled");
  repos ??= new ParchiRepositories(new FirestoreBackend(firestoreClient(cfg.projectId, cfg.databaseId), cfg.environment));
  return repos;
}

// ---------------------------------------------------------------- session (signed, httpOnly cookie)

export const SESSION_COOKIE = "parchi_data_session";
const SESSION_TTL_S = 12 * 3600;

const sign = (payload: string, secret: string) => createHmac("sha256", secret).update(payload).digest("base64url");
const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function checkAccessCode(code: string): boolean {
  const { accessCode } = getDataConfig();
  // Compare HMACs so the comparison is constant-time regardless of input length.
  return !!accessCode && safeEq(sign(code, "parchi-code"), sign(accessCode, "parchi-code"));
}

export function issueSession(res: NextResponse, req: Request) {
  const { sessionSecret, environment } = getDataConfig();
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_S;
  const payload = `${environment}.${exp}`;
  res.cookies.set(SESSION_COOKIE, `${payload}.${sign(payload, sessionSecret)}`, {
    httpOnly: true, sameSite: "strict", path: "/api/data", maxAge: SESSION_TTL_S, secure: isHttps(req),
  });
}

export function clearSession(res: NextResponse, req: Request) {
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "strict", path: "/api/data", maxAge: 0, secure: isHttps(req) });
}

export function hasSession(req: Request): boolean {
  const { sessionSecret, environment } = getDataConfig();
  const raw = cookieValue(req, SESSION_COOKIE);
  if (!raw || !sessionSecret) return false;
  const i = raw.lastIndexOf(".");
  if (i < 0) return false;
  const payload = raw.slice(0, i), mac = raw.slice(i + 1);
  if (!safeEq(mac, sign(payload, sessionSecret))) return false;
  const [env, exp] = [payload.slice(0, payload.lastIndexOf(".")), Number(payload.slice(payload.lastIndexOf(".") + 1))];
  return env === environment && Number.isFinite(exp) && exp > Date.now() / 1000;
}

function cookieValue(req: Request, name: string) {
  const header = req.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

const isHttps = (req: Request) => req.headers.get("x-forwarded-proto") === "https" || new URL(req.url).protocol === "https:";

// ---------------------------------------------------------------- route helpers

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
export const reject = (r: Rejection) => json({ error: r.message, code: r.code, ...(r.issues && { issues: r.issues.map(({ key, message }) => ({ key, message })) }) }, r.status);

/**
 * Wraps every /api/data route: same-origin + rate limit, firestore mode, valid session, then the handler.
 * Storage errors are reported without request bodies (no patient text or transcripts in logs).
 */
export async function withData(req: Request, handler: (repos: ParchiRepositories) => Promise<Response>): Promise<Response> {
  const blocked = guard(req, "data");
  if (blocked) return blocked;
  if (getDataConfig().mode !== "firestore") return json({ error: "Cloud data mode is not enabled on this server. Data stays in this browser.", code: "local_mode" }, 404);
  if (!hasSession(req)) return json({ error: "Demo access code required.", code: "unauthorized" }, 401);
  try {
    return await handler(getRepositories());
  } catch (e) {
    const err = e as { code?: unknown; message?: string };
    console.error(`[parchi:data] storage error code=${String(err.code ?? "unknown")} ${(err.message ?? "").slice(0, 160)}`);
    return json({ error: "The cloud data store is unavailable. Your last change was not saved.", code: "storage_unavailable" }, 503);
  }
}

/** Parse the JSON body against a zod schema; returns a 400 response on failure. */
export async function body<T>(req: Request, schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } } }) {
  const raw = await req.json().catch(() => undefined);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { ok: false as const, error: json({ error: `Invalid request: ${i ? `${i.path.join(".") || "body"} — ${i.message}` : "malformed body"}`, code: "bad_request" }, 400) };
  }
  return { ok: true as const, data: parsed.data };
}

export async function routeId(params: Promise<{ id: string }>) {
  const { id } = await params;
  return IdSchema.safeParse(id).success ? id : null;
}
export const badId = () => json({ error: "Invalid id.", code: "bad_request" }, 400);
