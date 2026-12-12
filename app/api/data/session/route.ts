import { z } from "zod";
import { guard } from "@/lib/rateLimit";
import { body, checkAccessCode, clearSession, getDataConfig, issueSession, json } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ accessCode: z.string().min(1).max(128) });

/** Exchange the demo access code for a short-lived, httpOnly session cookie scoped to /api/data. */
export async function POST(req: Request) {
  const blocked = guard(req, "session");
  if (blocked) return blocked;
  if (getDataConfig().mode !== "firestore") return json({ error: "Cloud data mode is not enabled on this server.", code: "local_mode" }, 404);
  const b = await body(req, Body);
  if (!b.ok) return b.error;
  if (!checkAccessCode(b.data.accessCode)) return json({ error: "Incorrect access code.", code: "unauthorized" }, 401);
  const res = json({ ok: true });
  issueSession(res, req);
  return res;
}

export async function DELETE(req: Request) {
  const res = json({ ok: true });
  clearSession(res, req);
  return res;
}
