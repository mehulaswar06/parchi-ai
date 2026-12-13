import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { guard } from "../rateLimit";
import { isDbConfigured } from "../db/client";
import { PostgresBackend, parchiPool } from "./backends/postgres";
import { IdSchema, SYNTHETIC_ENVIRONMENT } from "./models";
import { ParchiRepositories } from "./repository";
import type { Rejection } from "./approval";

/**
 * Data-mode configuration (server-only). Modes are explicit:
 *  - "local"     (default, keyless): data lives only in the browser's localStorage. Nothing is sent here.
 *  - "postgres"  : canonical records in Postgres. Synthetic demo environment only. No access code or session
 *                  (product decision, 2026-12-13): every page reads and writes the one shared database.
 * A postgres request with missing settings is reported as misconfigured; the app then shows an error, never browser data.
 */
export function getDataConfig() {
  const requested = process.env.PARCHI_DATA_MODE?.trim() === "postgres" ? "postgres" : "local";
  const environment = process.env.PARCHI_DATA_ENV?.trim() || SYNTHETIC_ENVIRONMENT;
  const accessCode = process.env.PARCHI_DEMO_ACCESS_CODE ?? "";
  const sessionSecret = process.env.PARCHI_SESSION_SECRET ?? "";
  const problems: string[] = [];
  if (requested === "postgres") {
    if (!isDbConfigured()) problems.push("POSTGRES_DB_URL is not set");
    if (sessionSecret.length < 32) problems.push("PARCHI_SESSION_SECRET must be at least 32 characters");
    // Only clearly synthetic namespaces may be used by this prototype.
    if (!/^(demo|test)-[a-z0-9-]{1,40}$/.test(environment)) problems.push("PARCHI_DATA_ENV must start with demo- or test-");
  }
  const mode: "postgres" | "local" = requested === "postgres" && !problems.length ? "postgres" : "local";
  return { requested, mode, environment, problems, accessCode, sessionSecret };
}

let repos: ParchiRepositories | null = null;
export function getRepositories(): ParchiRepositories {
  const cfg = getDataConfig();
  if (cfg.mode !== "postgres") throw new Error("Postgres data mode is not enabled");
  repos ??= new ParchiRepositories(new PostgresBackend(parchiPool(), cfg.environment));
  return repos;
}

// ---------------------------------------------------------------- route helpers

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
export const reject = (r: Rejection) => json({ error: r.message, code: r.code, ...(r.issues && { issues: r.issues.map(({ key, message }) => ({ key, message })) }) }, r.status);

/**
 * Wraps every /api/data route: same-origin + rate limit, postgres mode, then the handler (no access-code session).
 * Storage errors are reported without request bodies (no patient text or transcripts in logs).
 */
export async function withData(req: Request, handler: (repos: ParchiRepositories) => Promise<Response>): Promise<Response> {
  const blocked = guard(req, "data");
  if (blocked) return blocked;
  if (getDataConfig().mode !== "postgres") return json({ error: "Cloud data mode is not enabled on this server. Data stays in this browser.", code: "local_mode" }, 404);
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
