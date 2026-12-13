import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { accessCodeSecret, hashAccessCode } from "@/lib/confirm";
import { bolnaToolAuthorized } from "@/lib/calls/bolnaTool";
import { verifyAccess, type VerifyDeps } from "@/lib/access/verify";
import { isDbConfigured } from "@/lib/db/client";
import { accessLookups } from "@/lib/db/access";
import { lookupCode, recentFailures, recordAccessEvent } from "@/lib/db/inbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "cache-control": "no-store" };

/**
 * PIN check: POST JSON { "phone": "<number>", "pin": "<6 digits>" } -> 200 `true` or `false` (a JSON boolean).
 * `true` only when the PIN is correct, current, not locked out, and the phone belongs to that PIN's patient
 * (the patient's own number or a caregiver with consent). Anything else, including a malformed body, is `false`.
 * Auth: `Authorization: Bearer <BOLNA_TOOL_SECRET>` or `X-Api-Secret: <BOLNA_TOOL_SECRET>` (>= 24 chars).
 * Missing or wrong secret -> 401; server not configured -> 503. The PIN and phone are never logged or stored in plain text.
 */
export async function POST(req: Request) {
  const secret = process.env.BOLNA_TOOL_SECRET?.trim() ?? "";
  if (secret.length < 24) return NextResponse.json({ error: "Not configured.", code: "not_configured" }, { status: 503, headers: noStore });
  if (!bolnaToolAuthorized(secret, req.headers.get("authorization"), req.headers.get("x-api-secret")))
    return NextResponse.json({ error: "Unauthorized.", code: "unauthorized" }, { status: 401, headers: noStore });
  const codeSecret = accessCodeSecret();
  if (!isDbConfigured() || !codeSecret) return NextResponse.json({ error: "Not configured.", code: "not_configured" }, { status: 503, headers: noStore });

  const body = (await req.json().catch(() => null)) as { phone?: unknown; pin?: unknown } | null;
  const phone = typeof body?.phone === "string" || typeof body?.phone === "number" ? String(body.phone).replace(/\D/g, "") : "";
  const pin = typeof body?.pin === "string" || typeof body?.pin === "number" ? String(body.pin).replace(/[\s.,-]/g, "") : "";
  if (phone.length < 8 || phone.length > 15 || !/^\d{6}$/.test(pin)) return NextResponse.json(false, { headers: noStore });

  const deps: VerifyDeps = {
    ...accessLookups, lookupCode, recentFailures, recordAccessEvent,
    hashCode: (c) => hashAccessCode(c, codeSecret), callerSecret: codeSecret,
  };
  try {
    const r = await verifyAccess(deps, { channel: "call", sessionId: `pin-check:${randomUUID()}`, number: phone, pin });
    return NextResponse.json(r.ok && r.pinVerified, { headers: noStore });
  } catch (e) {
    console.warn(`[pin-verify] error: ${(e as Error).name}`); // never the body: it holds the PIN
    return NextResponse.json(false, { headers: noStore });
  }
}
