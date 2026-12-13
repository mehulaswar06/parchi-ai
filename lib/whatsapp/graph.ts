import "server-only";
import { WA_LIMITS, getWhatsAppConfig } from "./config";

/** Thin wrapper over the Meta WhatsApp Cloud API (Graph). Errors carry Meta's code/message but never the token. */
export class WhatsAppError extends Error {
  constructor(message: string, public status: number, public code: string) { super(message); }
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
    throw new WhatsAppError(msg, res.status === 401 ? 502 : res.status === 429 ? 429 : 502, String(code ?? res.status));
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
export function sendPrescriptionTemplate(o: { to: string; lang: "hi" | "mr"; patient: string; doctor: string; date: string; buttonPayload: string }) {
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

/* Session messages below are free-form: Meta delivers them only inside the 24-hour window opened by the patient's
 * last message, and otherwise rejects them with code 131047 (mapped to a WhatsAppError above). */

/** Plain text. WhatsApp caps a text body at 4096 characters. */
export function sendText(to: string, body: string) {
  if (!body.trim() || body.length > 4096) throw new WhatsAppError("The message text is empty or too long.", 400, "bad_text");
  return sendMessage({ to, type: "text", text: { preview_url: false, body } });
}

/** Audio fetched by Meta from a public HTTPS URL (here: the signed, expiring approved-audio link). */
export function sendAudioLink(to: string, link: string) {
  if (!/^https:\/\//.test(link)) throw new WhatsAppError("The audio link must be public HTTPS.", 400, "bad_link");
  return sendMessage({ to, type: "audio", audio: { link } });
}

export interface ReplyButton { id: string; title: string }
/** Up to three reply buttons. Meta limits: body 1024 chars, button title 20 chars, button id 256 chars. */
export function sendReplyButtons(to: string, body: string, buttons: ReplyButton[]) {
  if (!body.trim() || body.length > 1024) throw new WhatsAppError("The message text is empty or too long.", 400, "bad_text");
  if (!buttons.length || buttons.length > 3 || buttons.some((b) => !b.title || [...b.title].length > 20 || !b.id || b.id.length > 256))
    throw new WhatsAppError("Invalid reply buttons.", 400, "bad_buttons");
  return sendMessage({
    to, type: "interactive",
    interactive: { type: "button", body: { text: body }, action: { buttons: buttons.map((b) => ({ type: "reply", reply: { id: b.id, title: b.title } })) } },
  });
}
