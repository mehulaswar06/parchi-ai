/**
 * Bolna custom-function endpoint logic for releasing the approved patient script (parchi-ai-tik). Pure + dependency-injected
 * (no DB, no server-only) so scripts/bolna-tool-check.ts can run it with fakes.
 *
 * Request format (verified against Bolna's custom-function docs): Bolna calls our URL with the function's `param` values as
 * the JSON body (POST) or query string (GET), plus the configured `api_token` as the Authorization header and any extra
 * `headers` (we recommend `X-Api-Secret`). Bolna does NOT document passing the execution id or the caller's number to the
 * tool, so the caller is bound server-side: `call_key` (an opaque id we put in user_data at dial time; it is not health data)
 * identifies OUR call record, and the number we dialled comes from that record. A `caller_number` param, if the agent
 * supplies one, is only cross-checked against it, never trusted.
 *
 * Nothing health-related leaves Parchi until lib/access/verify.ts (shared with WhatsApp) passes: the dialled number belongs to the
 * patient or a caregiver registered with consent AND the PIN is right. Same hashing, status, lockout rules and access_events as
 * the inbound Parchi Suno line (lib/inbound).
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { isLanguage as isLang, type Language as Lang } from "../languages";
import { hashCaller } from "../inbound/flow";
import { sameNumber, tail10, verifyAccess, type AccessCodeRow, type VerifyDeny, type VerifyDeps } from "../access/verify";

export { sameNumber };

export type DenyReason = "bad_request" | "unknown_call" | "call_not_active" | "caller_mismatch" | "wrong_code" | "expired" | "revoked" | "locked" | "no_script" | "unavailable";

/** Fixed, health-free phrases the agent may relay. English; the agent speaks them in the patient's language. */
export const DENY_MESSAGE: Record<DenyReason, string> = {
  bad_request: "The code was not understood. Ask the patient to say the six digit code again.",
  unknown_call: "This service is not available. Thank the patient and end the call.",
  call_not_active: "This service is not available. Thank the patient and end the call.",
  caller_mismatch: "This service is not available. Thank the patient and end the call.",
  wrong_code: "That code is not correct. Ask the patient to say the six digit code again.",
  expired: "That code has expired. Tell the patient to ask their doctor for a new code, then end the call.",
  revoked: "That code is no longer valid. Tell the patient to ask their doctor for a new code, then end the call.",
  locked: "This service is not available right now. Tell the patient to try later or contact their doctor, then end the call.",
  no_script: "This service is not available. Thank the patient and end the call.",
  unavailable: "This service is not available. Thank the patient and end the call.",
};
export type ToolResult = { status: "ok"; language: Lang; script: string } | { status: "denied"; reason: DenyReason; message: string };
const deny = (reason: DenyReason): ToolResult => ({ status: "denied", reason, message: DENY_MESSAGE[reason] });

export interface ToolInput { callKey: string; pin: string; callerNumber: string | null; language: Lang | null }

const s = (v: unknown, max: number) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) : "");
/** Accepts the flat param object Bolna posts. A PIN spoken as "1 2 3 4 5 6" or "123-456" is normalised to digits. Null = malformed. */
export function parseToolInput(body: unknown): ToolInput | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const callKey = s(b.call_key, 64);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(callKey)) return null;
  const pin = s(b.pin, 40).replace(/[\s.,-]/g, "");
  const language = isLang(b.language) ? b.language : null;
  return { callKey, pin, callerNumber: s(b.caller_number, 30).replace(/\D/g, "") || null, language };
}

/** `Authorization: Bearer <secret>` (Bolna api_token) or `X-Api-Secret: <secret>`. Constant time; weak/empty secret never authorizes. Query-string secrets are NOT accepted. */
export function bolnaToolAuthorized(secret: string, authHeader: string | null, apiSecretHeader: string | null): boolean {
  if (secret.length < 24) return false;
  const given = (authHeader ?? "").replace(/^Bearer\s+/i, "") || apiSecretHeader || "";
  if (!given) return false;
  const h = (x: string) => createHash("sha256").update(x).digest();
  return timingSafeEqual(h(given), h(secret));
}

export interface ToolCall { key: string; callSid: string; to: string; prescriptionId: string; stage: string; language: string; createdAt: Date }
export type ToolCodeRow = AccessCodeRow;
export interface ToolDeps extends VerifyDeps {
  getCall(key: string): Promise<ToolCall | null>;
  /** Approved speech text of the prescription's live revision for this language (null if none). */
  getScript(prescriptionId: string, revisionId: string, language: Lang): Promise<string | null>;
}
export const ACTIVE_CALL_STAGES = ["queued", "answered"];
export const CALL_MAX_AGE_MS = 60 * 60 * 1000;

const DENY_MAP: Record<VerifyDeny, DenyReason> = {
  bad_pin: "bad_request", pin_required: "bad_request", wrong_code: "wrong_code", expired: "expired", revoked: "revoked", locked: "locked",
  number_not_registered: "caller_mismatch", no_consent: "unavailable", no_prescription: "unavailable",
};

/** The only path by which a Bolna agent receives health text. */
export async function releaseScript(d: ToolDeps, input: ToolInput): Promise<ToolResult> {
  const now = d.now ?? new Date();
  const call = await d.getCall(input.callKey);
  if (!call) return deny("unknown_call");
  const sid = call.callSid || call.key;
  const lang: Lang = input.language ?? (isLang(call.language) ? call.language : "hi");
  const ev = (type: string, more: { codeHash?: string; revisionId?: string; language?: string } = {}) => d.recordAccessEvent({ callSid: sid, type, callerHash: hashCaller(tail10(call.to) || "unknown", d.callerSecret), ...more });
  

  if (!ACTIVE_CALL_STAGES.includes(call.stage) || now.getTime() - call.createdAt.getTime() > CALL_MAX_AGE_MS) { await ev("call_inactive", { language: lang }); return deny("call_not_active"); }
  if (input.callerNumber && !sameNumber(input.callerNumber, call.to)) { await ev("caller_mismatch", { language: lang }); return deny("caller_mismatch"); }

  // Shared with WhatsApp: the number WE dialled must belong to the patient / a consented caregiver AND the PIN must be right.
  const v = await verifyAccess(d, { channel: "call", sessionId: sid, number: call.to, pin: input.pin, prescriptionId: call.prescriptionId, language: lang });
  if (!v.ok) return deny(DENY_MAP[v.reason]);
  const script = await d.getScript(call.prescriptionId, v.revisionId, lang);
  if (!script) { await ev("audio_unavailable", { codeHash: v.codeHash ?? undefined, revisionId: v.revisionId, language: lang }); return deny("no_script"); }
  await ev("script_released", { codeHash: v.codeHash ?? undefined, revisionId: v.revisionId, language: lang });
  return { status: "ok", language: lang, script };
}
