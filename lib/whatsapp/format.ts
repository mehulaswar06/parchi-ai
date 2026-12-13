import type { ScriptLine } from "../script";

/** Pure WhatsApp helpers (no server-only, no DB) so scripts/whatsapp-check.ts can test them with tsx. */

export type WaLang = "hi" | "mr";

/** Digits only; a bare 10-digit number is treated as Indian (+91), matching the calls flow. */
export function normalizePhone(raw: string): string {
  const d = raw.replace(/\D/g, "");
  return d.length === 10 ? `91${d}` : d;
}
/** Last 10 digits, used to match a stored (possibly un-prefixed) patient phone against a WhatsApp sender. */
export const phoneTail = (raw: string) => raw.replace(/\D/g, "").slice(-10);

const FOOTER: Record<WaLang, string> = {
  hi: "जवाब दें: \"ले ली\" (या 1) = दवा ले ली, \"मदद\" (या 2) = मदद चाहिए, \"दवा\" = जानकारी दोबारा, STOP = संदेश बंद करें। आप voice note भी भेज सकते हैं।",
  mr: "उत्तर द्या: \"घेतले\" (किंवा 1) = औषध घेतले, \"मदत\" (किंवा 2) = मदत हवी, \"औषध\" = माहिती पुन्हा, STOP = संदेश बंद करा. तुम्ही voice note पण पाठवू शकता.",
};

/** Message text from the STORED revision script lines only (never diagnosis; the script has none). */
export function buildMessageText(lines: ScriptLine[], lang: WaLang): string {
  return `${lines.map((l) => l.text).join("\n")}\n\n${FOOTER[lang]}`;
}

export type ReplyKind = "stop" | "taken" | "help" | "listen" | "unknown";
export interface Reply { kind: ReplyKind; revisionId?: string }

const norm = (s: string) => s.normalize("NFC").trim().toLowerCase().replace(/[.!।\s]+$/g, "");
const STOP = new Set(["stop", "unsubscribe", "रुको", "बंद", "थांबा"]);
const TAKEN = new Set(["1", "taken", "done", "yes", "ले ली", "ली", "घेतली", "घेतले", "हाँ", "हां", "हो"]);
const HELP = new Set(["2", "help", "मदद", "मदत"]);

/** Maps a patient's inbound text or quick-reply payload to the shared response model. Unknown text is ignored, never guessed. */
export function classifyReply(input: { text?: string | null; payload?: string | null }): Reply {
  const p = input.payload?.trim();
  if (p?.startsWith("listen:")) {
    const rev = p.slice(7);
    return /^[A-Za-z0-9_-]{1,64}$/.test(rev) ? { kind: "listen", revisionId: rev } : { kind: "unknown" };
  }
  const t = norm(input.text ?? input.payload ?? "");
  if (STOP.has(t)) return { kind: "stop" };
  if (HELP.has(t)) return { kind: "help" };
  if (TAKEN.has(t)) return { kind: "taken" };
  return { kind: "unknown" };
}

export type WaEventType = "wa_sent" | "wa_delivered" | "wa_read" | "wa_failed" | "wa_voice_sent";

/** Twilio MessageStatus / Meta status -> stored event type (queued/sending/accepted are not stored). */
export function eventTypeForStatus(status: string): WaEventType | null {
  switch (status.toLowerCase()) {
    case "sent": return "wa_sent";
    case "delivered": return "wa_delivered";
    case "read": return "wa_read";
    case "failed": case "undelivered": return "wa_failed";
    default: return null;
  }
}

export type DeliveryStatus = "sent" | "delivered" | "read" | "failed";
const RANK: Record<string, number> = { wa_sent: 1, wa_delivered: 2, wa_read: 3 };

/** Events newest-first. Status of the latest send: failed wins, otherwise the furthest of sent < delivered < read. */
export function summarizeDelivery(events: { sid: string; type: string }[]): { status: DeliveryStatus; voiceSent: boolean } | null {
  const first = events.find((e) => e.type === "wa_sent");
  if (!first) return null;
  const mine = events.filter((e) => e.sid === first.sid);
  if (mine.some((e) => e.type === "wa_failed")) return { status: "failed", voiceSent: events.some((e) => e.type === "wa_voice_sent") };
  const best = Math.max(...mine.map((e) => RANK[e.type] ?? 0));
  const status: DeliveryStatus = best >= 3 ? "read" : best === 2 ? "delivered" : "sent";
  return { status, voiceSent: events.some((e) => e.type === "wa_voice_sent") };
}
