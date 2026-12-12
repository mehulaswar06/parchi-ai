/**
 * Doctor session: an HMAC-signed, expiring cookie. Web Crypto only, so it runs in both the
 * proxy (edge-style runtime) and Node route handlers. Server-side only — the passcode and
 * signing secret are never sent to the client or logged.
 */
export const SESSION_COOKIE = "parchi_doctor";
export const SESSION_TTL_S = 12 * 60 * 60;

const enc = new TextEncoder();

function b64url(buf: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Passcode, or null when unset (auth then fails closed: nobody can log in). */
export function configuredPasscode(): string | null {
  const p = process.env.PARCHI_DOCTOR_PASSCODE;
  return p && p.length > 0 ? p : null;
}

async function hmac(data: string): Promise<string | null> {
  const pass = configuredPasscode();
  if (!pass) return null;
  // Dedicated secret if provided; otherwise derived from the passcode (rotating it invalidates sessions).
  const secret = process.env.PARCHI_SESSION_SECRET || `parchi-session:${pass}`;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

/** Constant-time string comparison (digests of equal length). */
async function safeEqual(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const x = new Uint8Array(da), y = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export async function passcodeMatches(input: string): Promise<boolean> {
  const pass = configuredPasscode();
  if (!pass) return false;
  return safeEqual(input, pass);
}

export async function createSessionToken(now = Date.now()): Promise<string | null> {
  const exp = Math.floor(now / 1000) + SESSION_TTL_S;
  const payload = `v1.${exp}`;
  const sig = await hmac(payload);
  return sig ? `${payload}.${sig}` : null;
}

export async function verifySessionToken(token: string | undefined | null, now = Date.now()): Promise<boolean> {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp * 1000 < now) return false;
  const expected = await hmac(`${parts[0]}.${parts[1]}`);
  return expected !== null && (await safeEqual(parts[2], expected));
}
