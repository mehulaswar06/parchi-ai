import { handleInbound } from "@/lib/inbound/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Twilio inbound voice webhook for "Parchi Suno" (configure the number's voice URL: POST .../api/inbound/voice). */
export const POST = handleInbound;
