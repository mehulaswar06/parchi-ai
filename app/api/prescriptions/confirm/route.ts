import { NextResponse } from "next/server";
import { accessCodeSecret, prepareConfirmation } from "@/lib/confirm";
import { isDbConfigured } from "@/lib/db/client";
import { ConfirmConflict, confirmPrescription } from "@/lib/db/confirm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "cache-control": "no-store" };
const fail = (status: number, error: string, code: string, extra: object = {}) => NextResponse.json({ error, code, ...extra }, { status, headers });

/** Doctor-authenticated (proxy.ts). The only server write: immutable revision + hashed one-time-visible access code. */
export async function POST(req: Request) {
  let raw: unknown;
  try { raw = await req.json(); } catch { return fail(400, "Body must be JSON.", "bad_json"); }

  const prepared = prepareConfirmation(raw);
  if (!prepared.ok || !prepared.body) return fail(400, prepared.ok ? "Invalid payload." : prepared.error, "invalid_draft", { issues: prepared.ok ? [] : prepared.issues ?? [] });

  if (!isDbConfigured()) return fail(503, "Database is not configured; confirmation was not saved on the server.", "db_unconfigured");
  const secret = accessCodeSecret();
  if (!secret) return fail(503, "Server secret is not configured.", "secret_unconfigured");

  try {
    const r = await confirmPrescription(prepared.body, { fingerprint: prepared.fingerprint, snapshot: prepared.snapshot, secret });
    // The plaintext code appears only in this response body. Never log it.
    return NextResponse.json({
      revisionId: r.revisionId, version: r.version, supersededVersion: r.supersededVersion, fingerprint: r.fingerprint,
      accessCode: r.code, accessCodeExpiresAt: r.expiresAt.toISOString(), scripts: prepared.snapshot.scripts,
      doseCount: r.doseCount, doseFlags: r.doseFlags,
    }, { headers });
  } catch (e) {
    if (e instanceof ConfirmConflict) return fail(409, e.message, "conflict");
    console.error("confirm failed:", e instanceof Error ? e.name : "error");
    return fail(500, "Could not save the confirmation.", "server_error");
  }
}
