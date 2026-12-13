import { createHmac, timingSafeEqual } from "node:crypto";
import { isLanguage, type Language } from "./languages";

/**
 * Signed, expiring capability token for approved patient audio. Pure (no DB, no server-only) so it is unit-checkable.
 * Format: base64url(JSON payload) "." base64url(HMAC-SHA256). The payload names the exact revision + language +
 * audioVersion; the fetch route still re-checks latest+confirmed against the DB, so a valid token alone never wins.
 * Tokens must never be logged.
 */
export type AudioLang = Language;
export interface AudioTokenClaims { rev: string; lang: AudioLang; av: number; exp: number }

export const AUDIO_TOKEN_TTL_S = 15 * 60;
export const AUDIO_TOKEN_MAX_TTL_S = 60 * 60;

/** Distinct domain label so a token can never be confused with a session cookie or access-code hash. */
export function audioTokenSecret(env: Record<string, string | undefined> = process.env): string | null {
  if (env.PARCHI_SESSION_SECRET) return `parchi-approved-audio:${env.PARCHI_SESSION_SECRET}`;
  if (env.PARCHI_DOCTOR_PASSCODE) return `parchi-approved-audio:passcode:${env.PARCHI_DOCTOR_PASSCODE}`;
  return null;
}

const sign = (body: string, secret: string) => createHmac("sha256", secret).update(`audio.v1.${body}`).digest("base64url");

export function signAudioToken(c: Omit<AudioTokenClaims, "exp">, secret: string, opts: { ttlS?: number; now?: number } = {}): string {
  const ttl = Math.min(Math.max(1, opts.ttlS ?? AUDIO_TOKEN_TTL_S), AUDIO_TOKEN_MAX_TTL_S);
  const exp = Math.floor((opts.now ?? Date.now()) / 1000) + ttl;
  const body = Buffer.from(JSON.stringify({ rev: c.rev, lang: c.lang, av: c.av, exp } satisfies AudioTokenClaims)).toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

/** Returns claims only for an untampered, unexpired token; otherwise null. Signature compared in constant time. */
export function verifyAudioToken(token: string, secret: string, now = Date.now()): AudioTokenClaims | null {
  if (typeof token !== "string" || token.length > 600) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const a = Buffer.from(parts[1]), b = Buffer.from(sign(parts[0], secret));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const c = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as Partial<AudioTokenClaims>;
    if (typeof c.rev !== "string" || !isLanguage(c.lang) || !Number.isInteger(c.av) || !Number.isFinite(c.exp)) return null;
    if ((c.exp as number) * 1000 < now) return null;
    return { rev: c.rev, lang: c.lang, av: c.av as number, exp: c.exp as number };
  } catch { return null; }
}
