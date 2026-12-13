import "server-only";
import { WA_LIMITS, getWhatsAppConfig } from "./config";
import type { Language } from "../languages";

/** Thin wrapper over the Meta WhatsApp Cloud API (Graph). Errors carry Meta's code/message but never the token. */
export class WhatsAppError extends Error {
  /** `rejected` = Graph answered with a 4xx error, i.e. the message was refused rather than possibly delivered. */
  constructor(message: string, public status: number, public code: string, public rejected = false) { super(message); }
}

async function graph(path: string, init: RequestInit): Promise<Record<string, unknown>> {
  const cfg = getWhatsAppConfig();
  const res = await fetch(`https://graph.facebook.com/${cfg.graphVersion}/${path}`, {
    ...init,
    headers: { authorization: `Bearer ${cfg.token}`, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(WA_LIMITS.timeoutMs),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: { code?: number; message?: string } } & Record<string, unknown>;
  if (!res.ok) {
    const code = body.error?.code;
    const msg = res.status === 401 || code === 190 ? "Meta rejected the access token (expired or invalid)."
      : code === 131030 ? "That number is not on the test-number recipient list in Meta's dashboard."
      : code === 132001 ? "The message template does not exist or is not approved for this language."
      : code === 131047 ? "The 24-hour reply window is closed; the patient must message first."
      : `WhatsApp request failed (HTTP ${res.status}${code ? `, code ${code}` : ""}).`;
    throw new WhatsAppError(msg, res.status === 401 ? 502 : res.status === 429 ? 429 : 502, String(code ?? res.status), res.status >= 400 && res.status < 500);
  }
  return body;
}

export async function uploadMedia(bytes: Buffer, mime: string, filename: string): Promise<string> {
  const form = new FormData();
  form.set("messaging_product", "whatsapp");
  form.set("type", mime);
  form.set("file", new Blob([new Uint8Array(bytes)], { type: mime }), filename);
  const out = await graph(`${getWhatsAppConfig().phoneId}/media`, { method: "POST", body: form });
  if (typeof out.id !== "string") throw new WhatsAppError("WhatsApp did not return a media id.", 502, "no_media_id");
  return out.id;
}

async function sendMessage(payload: Record<string, unknown>): Promise<string> {
  const out = await graph(`${getWhatsAppConfig().phoneId}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...payload }),
  });
  const id = (out.messages as { id?: string }[] | undefined)?.[0]?.id;
  if (!id) throw new WhatsAppError("WhatsApp did not return a message id.", 502, "no_message_id");
  return id;
}

/** Utility template (body-only, no document header): 3 body params, one quick-reply button ("listen"). */
export function sendPrescriptionTemplate(o: { to: string; lang: Language; patient: string; doctor: string; date: string; buttonPayload: string }) {
  return sendMessage({
    to: o.to,
    type: "template",
    template: {
      name: getWhatsAppConfig().templateName,
      language: { code: o.lang },
      components: [
        { type: "body", parameters: [o.patient, o.doctor, o.date].map((text) => ({ type: "text", text })) },
        { type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: o.buttonPayload }] },
      ],
    },
  });
}

/** Free-form audio: only deliverable inside the 24-hour window opened by the patient's button tap or message. */
export const sendAudio = (to: string, mediaId: string) => sendMessage({ to, type: "audio", audio: { id: mediaId } });

/** Generic template send: N body params and one quick-reply payload per button. Returns the provider message id. */
export function sendTemplateMessage(o: { to: string; name: string; lang: string; body: string[]; buttonPayloads: string[] }) {
  return sendMessage({
    to: o.to,
    type: "template",
    template: {
      name: o.name,
      language: { code: o.lang },
      components: [
        { type: "body", parameters: o.body.map((text) => ({ type: "text", text })) },
        ...o.buttonPayloads.map((payload, i) => ({ type: "button", sub_type: "quick_reply", index: String(i), parameters: [{ type: "payload", payload }] })),
      ],
    },
  });
}

/** Free-form text (inside the 24-hour window the patient's own message opened). */
export const sendText = (to: string, body: string) => sendMessage({ to, type: "text", text: { body, preview_url: false } });

/** Pre-built `interactive` message (reply buttons or list) from lib/whatsapp/interactive.ts. */
export const sendInteractive = (payload: Record<string, unknown>) => sendMessage(payload);
