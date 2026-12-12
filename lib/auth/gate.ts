/**
 * Doctor access gate (used by proxy.ts). Pure path classification so it can be tested directly.
 *
 * When PARCHI_DOCTOR_PASSCODE is set, every doctor page and doctor API requires a valid parchi_doctor session:
 * pages redirect to /login?next=…, APIs get 401. When it is NOT set, the app is the keyless demo and nothing is gated
 * (provider-backed features are separately off without their keys).
 *
 * Public paths each carry their own protection or are public by design:
 *   - landing page, /login, auth endpoints, health probes, Next static assets
 *   - provider callbacks that verify a cryptographic signature themselves (Twilio, Meta)
 *   - the reminder worker (Bearer PARCHI_WORKER_TOKEN), signed audio tokens, unguessable short-lived media ids
 *   - /api/data/* (its own access-code session; browser-only demo data otherwise)
 */
export type GateDecision = "public" | "doctor";

const PUBLIC_EXACT = new Set([
  "/", "/login", "/icon.svg", "/favicon.ico", "/robots.txt",
  "/api/auth/login", "/api/auth/logout",
  "/api/webhooks/whatsapp", // Meta X-Hub-Signature-256
  "/api/webhooks/elevenlabs", // ElevenLabs timestamped HMAC
  "/api/whatsapp/twilio-inbound", "/api/whatsapp/twilio-status", // Twilio signature
  "/api/calls/twiml", "/api/calls/gather", "/api/calls/remind-twiml", "/api/calls/remind-gather", // Twilio signature
  "/api/inbound/voice", // Twilio signature (Parchi Suno)
  "/api/calls/conversation/tool", // call-scoped signed bearer token
  "/api/worker/dispatch-due", // Bearer worker token
]);
const PUBLIC_PREFIX = [
  "/_next/", "/api/health/", "/api/data/",
  "/api/audio/", // signed, expiring audio token
  "/api/whatsapp/media/", // unguessable, short-lived id fetched by Twilio
];

export function classifyPath(pathname: string, method = "GET"): GateDecision {
  if (pathname === "/api/calls/result") return method === "POST" ? "public" : "doctor";
  if (PUBLIC_EXACT.has(pathname)) return "public";
  if (PUBLIC_PREFIX.some((p) => pathname.startsWith(p))) return "public";
  if (!pathname.startsWith("/api/") && /\.[a-z0-9]{2,5}$/i.test(pathname)) return "public"; // static files in /public
  return "doctor";
}

export const gateEnabled = (env: Record<string, string | undefined> = process.env) => !!env.PARCHI_DOCTOR_PASSCODE && env.PARCHI_DOCTOR_PASSCODE.length > 0;
