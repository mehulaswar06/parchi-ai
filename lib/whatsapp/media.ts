import "server-only";
import { randomBytes } from "node:crypto";
import { WA_LIMITS } from "./config";

/**
 * Short-lived public media for Twilio, which fetches attachments by URL. Ids are unguessable (72 random bits),
 * expire after an hour and are memory-only (per instance — a prototype limitation; production would use a bucket
 * with signed URLs). Only the confirmed-prescription PDF and voice note that this app itself generated are stored.
 */
interface Item { bytes: Buffer; mime: string; expires: number }
const items = new Map<string, Item>();

function prune() {
  const now = Date.now();
  for (const [k, v] of items) if (v.expires < now) items.delete(k);
  while (items.size > WA_LIMITS.maxMedia) items.delete(items.keys().next().value as string);
}

export function putMedia(bytes: Buffer, mime: string): string {
  prune();
  const id = randomBytes(9).toString("base64url");
  items.set(id, { bytes, mime, expires: Date.now() + WA_LIMITS.mediaTtlMs });
  return id;
}

export function getMedia(id: string): Item | null {
  const it = items.get(id);
  if (!it || it.expires < Date.now()) { items.delete(id); return null; }
  return it;
}
