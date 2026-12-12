import { NextResponse } from "next/server";
import { isDbConfigured } from "@/lib/db/client";
import { deliveryFor } from "@/lib/db/whatsapp";
import { getWhatsAppConfig } from "@/lib/whatsapp/config";

export const dynamic = "force-dynamic";

/** Reports whether sending is available, and (with ?rx=) the delivery status of the latest send. Never returns secrets or numbers. */
export async function GET(req: Request) {
  const c = getWhatsAppConfig();
  const rx = new URL(req.url).searchParams.get("rx");
  const db = isDbConfigured();
  let delivery: { status: string; voiceSent: boolean } | null = null;
  if (rx && db && c.enabled) delivery = await deliveryFor(rx.slice(0, 64)).catch(() => null);
  return NextResponse.json(
    { provider: c.provider, enabled: c.enabled && db, flag: c.flag, configured: c.configured, db, delivery },
    { headers: { "cache-control": "no-store" } },
  );
}
