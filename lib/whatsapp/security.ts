import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Meta webhook security primitives (server-only, no I/O).
 *  - X-Hub-Signature-256 = "sha256=" + hex(HMAC-SHA256(raw body bytes, App Secret)) — verified BEFORE any JSON parsing.
 *  - Opaque reminder references for interactive buttons: signed, server-validated, bound to one dose event.
 *  - Phone numbers are never stored: only a keyed hash (HMAC) is kept for matching.
 */

export const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;

export function verifyMetaSignature(rawBody: Uint8Array, header: string | null, appSecret: string): boolean {
  if (!appSecret || !header) return false;
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!m) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  const given = Buffer.from(m[1], "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Constant-time string comparison for the verify token (hash both sides so length leaks nothing). */
export function safeTokenEquals(a: string, b: string): boolean {
  if (!a || !b) return false;
  const h = (s: string) => createHmac("sha256", "parchi-verify-token").update(s).digest();
  return timingSafeEqual(h(a), h(b));
}

/** Digits only; India-first matching on the last 10 digits when both sides have at least 10. */
export const normalizePhone = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "");
export function phoneKey(p: string | null | undefined): string | null {
  const d = normalizePhone(p);
  return d.length >= 10 ? d.slice(-10) : null;
}
export const phoneHash = (p: string | null | undefined, secret: string) => {
  const k = phoneKey(p);
  return k ? createHmac("sha256", secret).update(`phone:${k}`).digest("hex").slice(0, 32) : null;
};

// ------------------------------------------------------------------ opaque interactive-button references

export type ButtonIntent = "TAKEN" | "NOT_YET" | "NEED_HELP";
const B64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const UNB64 = (s: string) => Buffer.from(s, "base64url").toString("utf8");
const mac = (body: string, secret: string) => createHmac("sha256", secret).update(`ref:${body}`).digest("base64url").slice(0, 32);

/** Reference to embed in a reminder's button payload (generated when the reminder is sent — later step). */
export function makeReminderRef(doseEventId: string, intent: ButtonIntent, secret: string): string {
  const body = B64(`${doseEventId}|${intent}`);
  return `pr1.${body}.${mac(body, secret)}`;
}

/** Returns the bound dose event + intent only if the signature is valid. Anything else -> null. */
export function readReminderRef(ref: string | null | undefined, secret: string): { doseEventId: string; intent: ButtonIntent } | null {
  if (!ref || ref.length > 400) return null;
  const m = /^pr1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{32})$/.exec(ref);
  if (!m) return null;
  const expected = Buffer.from(mac(m[1], secret));
  const given = Buffer.from(m[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const [doseEventId, intent] = UNB64(m[1]).split("|");
  if (!doseEventId || !["TAKEN", "NOT_YET", "NEED_HELP"].includes(intent)) return null;
  return { doseEventId, intent: intent as ButtonIntent };
}

/**
 * "Whose medicine?" picker on a number shared by several patients: a signed reference to one patient (plus whether
 * the request came as a voice note). Only accepted back from the same number, for a patient registered on it.
 */
export function makePatientPickRef(patientId: string, voice: boolean, secret: string): string {
  const body = B64(`${patientId}|${voice ? "v" : "t"}`);
  return `pp1.${body}.${mac(`pick:${body}`, secret)}`;
}

export function readPatientPickRef(ref: string | null | undefined, secret: string): { patientId: string; voice: boolean } | null {
  if (!ref || ref.length > 400) return null;
  const m = /^pp1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{32})$/.exec(ref);
  if (!m) return null;
  const expected = Buffer.from(mac(`pick:${m[1]}`, secret));
  const given = Buffer.from(m[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const [patientId, v] = UNB64(m[1]).split("|");
  return patientId && (v === "v" || v === "t") ? { patientId, voice: v === "v" } : null;
}

/**
 * Buttons sent with the prescription ("ले ली / मदद चाहिए / दवा सुनें"): a signed reference to the patient and the
 * action. "TAKEN" applies to that patient's most recent due open dose only; nothing is recorded if no dose is due.
 */
export type QuickAction = "TAKEN" | "HELP" | "LISTEN";
const QUICK: QuickAction[] = ["TAKEN", "HELP", "LISTEN"];
export function makeQuickRef(patientId: string, action: QuickAction, secret: string): string {
  const body = B64(`${patientId}|${action}`);
  return `qa1.${body}.${mac(`quick:${body}`, secret)}`;
}
export function readQuickRef(ref: string | null | undefined, secret: string): { patientId: string; action: QuickAction } | null {
  if (!ref || ref.length > 400) return null;
  const m = /^qa1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{32})$/.exec(ref);
  if (!m) return null;
  const expected = Buffer.from(mac(`quick:${m[1]}`, secret));
  const given = Buffer.from(m[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const [patientId, action] = UNB64(m[1]).split("|");
  return patientId && (QUICK as string[]).includes(action) ? { patientId, action: action as QuickAction } : null;
}
