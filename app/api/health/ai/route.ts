import { NextResponse } from "next/server";
import { getAiConfig } from "@/lib/ai/config";

export const dynamic = "force-dynamic";

/** Reports AI extraction configuration. Never returns credentials. */
export function GET() {
  const { provider, model, fallbackModels, enabled, keyConfigured } = getAiConfig();
  return NextResponse.json({ provider, model, fallbackModels, enabled, keyConfigured }, { headers: { "cache-control": "no-store" } });
}
