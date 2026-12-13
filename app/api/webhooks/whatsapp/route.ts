import { after } from "next/server";
import { getPatientRequestHandler } from "@/lib/whatsapp/patientRequestServer";
import { handleNotification, handleVerify, type HandlerResult } from "@/lib/whatsapp/handler";
import { getWebhookConfig, getWebhookRepositories } from "@/lib/whatsapp/webhookConfig";
import { raiseFollowUpAssistance } from "@/lib/db/followUps";
import { MAX_WEBHOOK_BODY_BYTES } from "@/lib/whatsapp/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Meta WhatsApp Cloud API webhook. Public by necessity; trust comes only from the verify token (GET) and the
 * X-Hub-Signature-256 HMAC over the raw body (POST). Not tied to the doctor session. Logs carry no message text
 * or phone numbers.
 */
const send = (r: HandlerResult) =>
  new Response(r.body, { status: r.status, headers: { "content-type": `${r.contentType}; charset=utf-8`, "cache-control": "no-store", "x-content-type-options": "nosniff" } });

export async function GET(req: Request) {
  return send(handleVerify(new URL(req.url).searchParams, getWebhookConfig().verifyToken));
}

export async function POST(req: Request) {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_WEBHOOK_BODY_BYTES) return send({ status: 413, body: JSON.stringify({ error: "Payload too large." }), contentType: "application/json" });
  const raw = new Uint8Array(await req.arrayBuffer()); // exact bytes Meta signed
  const c = getWebhookConfig();
  const r = await handleNotification(raw, req.headers.get("x-hub-signature-256"), { appSecret: c.appSecret, refSecret: c.refSecret, repos: getWebhookRepositories(), patientRequests: getPatientRequestHandler((fn) => after(fn)), onFollowUpNeedsDoctor: (id) => raiseFollowUpAssistance(getWebhookRepositories()!, id) });
  if (r.status >= 400) console.warn(`[parchi:whatsapp] POST -> ${r.status}`);
  return send(r);
}
