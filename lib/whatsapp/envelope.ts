import { z } from "zod";

/**
 * WhatsApp Business Account webhook envelope (Meta Cloud API). Only the fields Parchi needs are validated;
 * unknown fields are ignored. Message TEXT is read transiently for intent classification and never stored.
 */
const Message = z.object({
  id: z.string().min(1).max(200),
  from: z.string().min(5).max(32),
  timestamp: z.string().max(20).optional(),
  type: z.string().max(40),
  text: z.object({ body: z.string().max(4096) }).optional(),
  button: z.object({ payload: z.string().max(512).optional(), text: z.string().max(256).optional() }).optional(),
  audio: z.object({ id: z.string().max(200), mime_type: z.string().max(100).optional(), voice: z.boolean().optional() }).passthrough().optional(),
  interactive: z.object({
    type: z.string().max(40),
    button_reply: z.object({ id: z.string().max(512), title: z.string().max(256).optional() }).optional(),
    list_reply: z.object({ id: z.string().max(512), title: z.string().max(256).optional() }).optional(),
  }).optional(),
  context: z.object({ id: z.string().max(200).optional() }).optional(),
}).passthrough();

const Status = z.object({
  id: z.string().min(1).max(200),
  status: z.string().max(20),
  timestamp: z.string().max(20).optional(),
  recipient_id: z.string().max(32).optional(),
  errors: z.array(z.object({ code: z.number().optional(), title: z.string().max(300).optional() }).passthrough()).max(10).optional(),
}).passthrough();

const Value = z.object({
  messaging_product: z.string().max(40).optional(),
  metadata: z.object({ phone_number_id: z.string().max(40).optional() }).passthrough().optional(),
  messages: z.array(Message).max(100).optional(),
  statuses: z.array(Status).max(100).optional(),
}).passthrough();

export const EnvelopeSchema = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(z.object({
    id: z.string().max(64).optional(),
    changes: z.array(z.object({ field: z.string().max(40), value: Value })).max(50),
  })).min(1).max(50),
});

export type InboundMessage =
  | { kind: "text"; id: string; from: string; timestamp: string | null; text: string; contextId: string | null;
      /** Set by the WhatsApp assistant: intent already understood (rules, then AI); "audio" when the text is a voice-note transcript. */
      intent?: import("../responses/intent").ReplyIntent; via?: "audio" }
  | { kind: "button"; id: string; from: string; timestamp: string | null; payload: string; contextId: string | null }
  /** A voice note (or audio file). Only the media id is kept; the audio is fetched, transcribed in memory and discarded. */
  | { kind: "audio"; id: string; from: string; timestamp: string | null; mediaId: string; mimeType: string | null; contextId: string | null }
  | { kind: "unsupported"; id: string; from: string; timestamp: string | null; messageType: string };
export interface StatusUpdate { id: string; status: "sent" | "delivered" | "read" | "failed" | "other"; rawStatus: string; timestamp: string | null; recipient: string | null; errorCodes: number[] }

export function extractEvents(envelope: z.infer<typeof EnvelopeSchema>): { messages: InboundMessage[]; statuses: StatusUpdate[]; ignoredChanges: number } {
  const messages: InboundMessage[] = [];
  const statuses: StatusUpdate[] = [];
  let ignoredChanges = 0;
  for (const e of envelope.entry) for (const c of e.changes) {
    if (c.field !== "messages") { ignoredChanges++; continue; }
    for (const m of c.value.messages ?? []) {
      const base = { id: m.id, from: m.from, timestamp: m.timestamp ?? null, contextId: m.context?.id ?? null };
      if (m.type === "text" && m.text?.body) messages.push({ ...base, kind: "text", text: m.text.body });
      else if (m.type === "interactive" && (m.interactive?.button_reply?.id || m.interactive?.list_reply?.id)) messages.push({ ...base, kind: "button", payload: (m.interactive.button_reply?.id ?? m.interactive.list_reply?.id)! });
      else if (m.type === "button" && m.button?.payload) messages.push({ ...base, kind: "button", payload: m.button.payload });
      else if (m.type === "audio" && m.audio?.id) messages.push({ ...base, kind: "audio", mediaId: m.audio.id, mimeType: m.audio.mime_type ?? null });
      else messages.push({ kind: "unsupported", id: m.id, from: m.from, timestamp: base.timestamp, messageType: m.type });
    }
    for (const s of c.value.statuses ?? []) {
      const known = ["sent", "delivered", "read", "failed"].includes(s.status) ? (s.status as StatusUpdate["status"]) : "other";
      statuses.push({ id: s.id, status: known, rawStatus: s.status, timestamp: s.timestamp ?? null, recipient: s.recipient_id ?? null, errorCodes: (s.errors ?? []).map((x) => x.code ?? 0) });
    }
  }
  return { messages, statuses, ignoredChanges };
}
