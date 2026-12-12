import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getWhatsAppConfig } from "@/lib/whatsapp/config";
import { isDbConfigured } from "@/lib/db/client";
import { recordDeliveryStatus } from "@/lib/db/whatsapp";
import { handleInbound } from "@/lib/whatsapp/inbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Meta's subscription handshake: echo hub.challenge only if the verify token matches. */
export function GET(req: Request) {
  const cfg = getWhatsAppConfig();
  const q = new URL(req.url).searchParams;
  const ok = cfg.configured && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === cfg.verifyToken;
  return ok ? new Response(q.get("hub.challenge") ?? "", { status: 200 }) : new Response("Forbidden", { status: 403 });
}

function validSignature(raw: string, header: string | null, secret: string) {
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(raw).digest();
  const given = Buffer.from(header.slice(7), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

interface Change { value?: { statuses?: { id: string; status: string }[]; messages?: { from: string; type: string; text?: { body?: string }; button?: { payload?: string; text?: string } }[] } }

export async function POST(req: Request) {
  const cfg = getWhatsAppConfig();
  if (!cfg.configured || !isDbConfigured()) return new Response("Not configured", { status: 503 });
  const raw = await req.text();
  if (!validSignature(raw, req.headers.get("x-hub-signature-256"), cfg.appSecret)) return new Response("Bad signature", { status: 401 });

  let changes: Change[] = [];
  try { changes = (JSON.parse(raw).entry ?? []).flatMap((e: { changes?: Change[] }) => e.changes ?? []); } catch { return new Response("Bad payload", { status: 400 }); }

  try {
    for (const { value } of changes) {
      for (const s of value?.statuses ?? []) await recordDeliveryStatus(s.id, s.status);
      for (const m of value?.messages ?? []) {
        if (m.type === "text") await handleInbound({ from: m.from, text: m.text?.body });
        else if (m.type === "button") await handleInbound({ from: m.from, text: m.button?.text, payload: m.button?.payload });
      }
    }
  } catch (e) { console.warn(`[whatsapp] webhook failed: ${(e as Error).name}`); return new Response("Error", { status: 500 }); } // Meta retries; stores are idempotent
  return NextResponse.json({ ok: true });
}
