import "server-only";
import { WA_LIMITS } from "./config";

/**
 * In-memory delivery state (per server instance; lost on restart — a prototype limitation, like lib/rateLimit.ts).
 * Production would use a database / Cloud Storage so the webhook can hit any instance.
 */
export type WaStatus = "sent" | "delivered" | "read" | "failed" | "voice_sent";
export interface WaRecord {
  key: string; to: string; rxId: string; audioMediaId: string | null;
  messageId: string; status: WaStatus; updatedAt: number; voiceSent: boolean;
}

const byKey = new Map<string, WaRecord>();
const keyByMessageId = new Map<string, string>();

function prune() {
  const cutoff = Date.now() - WA_LIMITS.pendingTtlMs;
  for (const [k, r] of byKey) if (r.updatedAt < cutoff) { byKey.delete(k); keyByMessageId.delete(r.messageId); }
  while (byKey.size > WA_LIMITS.maxPending) {
    const oldest = byKey.keys().next().value as string;
    keyByMessageId.delete(byKey.get(oldest)!.messageId); byKey.delete(oldest);
  }
}

export function saveRecord(r: Omit<WaRecord, "updatedAt" | "voiceSent" | "status">) {
  prune();
  byKey.set(r.key, { ...r, status: "sent", voiceSent: false, updatedAt: Date.now() });
  keyByMessageId.set(r.messageId, r.key);
}
export const getByKey = (key: string) => byKey.get(key) ?? null;
export const getByRx = (rxId: string) => [...byKey.values()].reverse().find((r) => r.rxId === rxId) ?? null;
export const getByPhone = (to: string) => [...byKey.values()].reverse().find((r) => r.to === to) ?? null;

const ORDER: WaStatus[] = ["sent", "delivered", "read"];
export function applyStatus(messageId: string, status: string) {
  const r = byKey.get(keyByMessageId.get(messageId) ?? "");
  if (!r) return;
  if (status === "failed") r.status = "failed";
  else if ((ORDER as string[]).includes(status) && r.status !== "failed" && r.status !== "voice_sent" && ORDER.indexOf(status as WaStatus) > ORDER.indexOf(r.status)) r.status = status as WaStatus;
  r.updatedAt = Date.now();
}
export function markVoiceSent(key: string, keepStatus = false) { const r = byKey.get(key); if (r) { r.voiceSent = true; if (!keepStatus) r.status = "voice_sent"; r.updatedAt = Date.now(); } }
export function dropPhone(to: string) { for (const [k, r] of byKey) if (r.to === to) { keyByMessageId.delete(r.messageId); byKey.delete(k); } }
