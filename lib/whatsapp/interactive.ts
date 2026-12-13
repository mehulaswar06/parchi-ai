import { createHmac, timingSafeEqual } from "node:crypto";
import { languageName, pack, type Language } from "../languages";

/**
 * Pure builders and parsers for the patient-request WhatsApp messages (parchi-ai-jqr): Meta Cloud API `interactive`
 * payloads (reply buttons for up to 3 languages, a list beyond that), and the opaque ids carried by their taps.
 * Nothing here contains health data; ids carry at most a language code and a short signed grant.
 */
export const REQ_PREFIX = "rxreq:";
export type RequestTap = { kind: "send" } | { kind: "language"; lang: string; grant: string | null };

export const languageTapId = (lang: Language, grant: string | null) => `${REQ_PREFIX}lang:${lang}${grant ? `:${grant}` : ""}`;
/** Parses a button/list reply id. Anything that is not ours is null. The language code is validated by the caller (isLanguage). */
export function parseRequestId(id: string | null | undefined): RequestTap | null {
  if (!id || id.length > 256 || !id.startsWith(REQ_PREFIX)) return null;
  const parts = id.slice(REQ_PREFIX.length).split(":");
  if (parts[0] === "send" && parts.length === 1) return { kind: "send" };
  if (parts[0] === "lang" && /^[a-z]{2,3}$/.test(parts[1] ?? "") && parts.length <= 3) return { kind: "language", lang: parts[1], grant: parts[2] || null };
  return null;
}

export const textPayload = (to: string, body: string) => ({ to, type: "text", text: { body: body.slice(0, 4096), preview_url: false } });

/** Reply buttons for <= 3 choices (titles <= 20 chars), a list otherwise (rows <= 10, titles <= 24 chars). */
export function languageChooserPayload(to: string, languages: Language[], current: Language, grant: string | null, buttonLimit = 3) {
  const choices = [...new Set(languages)].filter((l) => l !== current);
  const body = { text: pack(current).whatsapp.languagePrompt };
  const title = (l: Language, max: number) => (pack(l).nativeName === pack(l).name ? languageName(l) : `${pack(l).nativeName}`).slice(0, max);
  if (choices.length === 0) return null;
  if (choices.length <= buttonLimit)
    return { to, type: "interactive", interactive: { type: "button", body, action: { buttons: choices.map((l) => ({ type: "reply", reply: { id: languageTapId(l, grant), title: title(l, 20) } })) } } };
  return { to, type: "interactive", interactive: { type: "list", body, action: { button: "Languages", sections: [{ title: "Languages", rows: choices.slice(0, 10).map((l) => ({ id: languageTapId(l, grant), title: title(l, 24), description: languageName(l) })) }] } } };
}

// ---- short signed grant: "this sender proved the PIN for this code", so a language tap works without re-typing it ----
const GRANT_TTL_S = 20 * 60;
const gmac = (body: string, secret: string) => createHmac("sha256", secret).update(`wa.lang.grant.v1.${body}`).digest("base64url").slice(0, 22);
/** `codeHash` (64 hex) is packed as base64url so the whole button id stays well under Meta's 256-char limit. */
export function signLangGrant(codeHash: string, callerHash: string, secret: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ h: Buffer.from(codeHash, "hex").toString("base64url"), c: callerHash.slice(0, 16), e: Math.floor(now / 1000) + GRANT_TTL_S })).toString("base64url");
  return `${body}.${gmac(body, secret)}`;
}
/** Returns the code hash only for an untampered, unexpired grant issued to THIS sender; otherwise null. */
export function verifyLangGrant(token: string | null | undefined, callerHash: string, secret: string, now = Date.now()): string | null {
  if (!token || token.length > 200) return null;
  const [b, s, extra] = token.split(".");
  if (!b || !s || extra !== undefined) return null;
  const x = Buffer.from(s), y = Buffer.from(gmac(b, secret));
  if (x.length !== y.length || !timingSafeEqual(x, y)) return null;
  try {
    const g = JSON.parse(Buffer.from(b, "base64url").toString("utf8")) as { h?: string; c?: string; e?: number };
    if (typeof g.h !== "string" || g.c !== callerHash.slice(0, 16) || !Number.isFinite(g.e) || (g.e as number) * 1000 < now) return null;
    const hex = Buffer.from(g.h, "base64url").toString("hex");
    return /^[0-9a-f]{64}$/.test(hex) ? hex : null;
  } catch { return null; }
}
