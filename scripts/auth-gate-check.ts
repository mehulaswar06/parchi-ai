/** Doctor access gate classification (parchi-ai-576). Offline:  npm run test:auth */
import assert from "node:assert/strict";
import { classifyPath, gateEnabled } from "../lib/auth/gate";

const doctor = ["/dashboard", "/new", "/patients", "/followups", "/activity", "/rx/rx-seed-1",
  "/api/calls/start", "/api/calls/remind", "/api/whatsapp/send", "/api/prescriptions/confirm", "/api/prescriptions/rx-1/audio",
  "/api/activity", "/api/activity/assistance/resolve", "/api/calls/result", "/api/extract", "/api/correct", "/api/voice/transcribe", "/api/voice/synthesize",
  "/api/webhooks/whatsappx", "/api/worker/dispatch-due/x", "/api/calls/start.json"];
const pub = ["/", "/login", "/icon.svg", "/_next/static/chunks/a.js", "/logo.png",
  "/api/auth/login", "/api/auth/logout", "/api/health/voice", "/api/health/db",
  "/api/webhooks/whatsapp", "/api/whatsapp/twilio-inbound", "/api/whatsapp/twilio-status", "/api/whatsapp/media/abc",
  "/api/calls/twiml", "/api/calls/gather", "/api/calls/remind-twiml", "/api/calls/remind-gather",
  "/api/inbound/voice", "/api/calls/conversation/tool", "/api/webhooks/elevenlabs", "/api/worker/dispatch-due", "/api/audio/tok", "/api/data/status", "/api/data/snapshot"];
for (const p of doctor) assert.equal(classifyPath(p), "doctor", p);
for (const p of pub) assert.equal(classifyPath(p), "public", p);
assert.equal(classifyPath("/api/calls/result", "POST"), "public", "signed Twilio callback");
assert.equal(gateEnabled({}), false, "keyless demo: no passcode, no gate");
assert.equal(gateEnabled({ PARCHI_DOCTOR_PASSCODE: "" }), false);
assert.equal(gateEnabled({ PARCHI_DOCTOR_PASSCODE: "x" }), true);
console.log(`AUTH GATE CHECKS PASSED (${doctor.length} doctor paths, ${pub.length} public paths)`);
