/**
 * Pure Bolna payload handling (no DB, no server-only) so it can be unit-checked with tsx.
 * Field names verified against Bolna's "Get execution" API reference (the webhook posts the same execution object):
 * `id` (the execution id; NOT `execution_id`), `status`, `transcript`, `summary`, `extracted_data`, `answered_by_voice_mail`,
 * `conversation_duration` (seconds), `termination_reason`, `telephony_data.recording_url`.
 * Bolna webhooks carry no signature; Bolna lets you add custom headers to the webhook, so we authenticate with a shared secret.
 */
import { createHash, timingSafeEqual } from "node:crypto";

/** Bolna execution status -> the Twilio status vocabulary the existing call state machine understands. */
export function mapBolnaStatus(s: string): string {
  switch (s) {
    case "ringing": return "ringing";
    case "in-progress": case "call-disconnected": return "in-progress"; // call-disconnected fires BEFORE finalisation; wait for completed
    case "completed": return "completed";
    case "busy": return "busy";
    case "no-answer": return "no-answer";
    case "canceled": return "canceled";
    case "failed": case "error": case "stopped": case "balance-low": return "failed";
    default: return "queued"; // queued, scheduled, initiated, rescheduled, unknown
  }
}

export const MAX_TRANSCRIPT_CHARS = 50_000;
const MAX_ANSWERS = 30;

export interface BolnaCallEnd {
  executionId: string;
  rawStatus: string;
  status: string; // Twilio vocabulary
  voicemail: boolean;
  transcript: string | null;
  summary: string | null;
  answers: Record<string, string>;
  recordingUrl: string | null;
  durationSec: number | null;
  terminationReason: string | null;
}

const str = (v: unknown, max = 2_000) => (typeof v === "string" && v.trim() ? v.slice(0, max) : null);

/** Flattens extracted_data to string values (objects become JSON). Bounded in count and size. */
export function normalizeAnswers(v: unknown): Record<string, string> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>).slice(0, MAX_ANSWERS)) {
    if (val === null || val === undefined || val === "") continue;
    out[k.slice(0, 80)] = (typeof val === "string" ? val : JSON.stringify(val)).slice(0, 1_000);
  }
  return out;
}

/** Null when the body is not a Bolna execution object with an id and a status. */
export function parseBolnaPayload(body: unknown): BolnaCallEnd | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const executionId = str(b.id, 200);
  const rawStatus = str(b.status, 50);
  if (!executionId || !rawStatus) return null;
  const tel = (b.telephony_data && typeof b.telephony_data === "object" ? b.telephony_data : {}) as Record<string, unknown>;
  const dur = typeof b.conversation_duration === "number" && Number.isFinite(b.conversation_duration) ? b.conversation_duration : null;
  return {
    executionId, rawStatus, status: mapBolnaStatus(rawStatus), voicemail: b.answered_by_voice_mail === true,
    transcript: str(b.transcript, MAX_TRANSCRIPT_CHARS), summary: str(b.summary), answers: normalizeAnswers(b.extracted_data),
    recordingUrl: str(tel.recording_url, 2_000), durationSec: dur, terminationReason: str(b.termination_reason, 100),
  };
}

/** Deterministic call_events.id: a duplicate delivery for the same execution inserts nothing. */
export const bolnaEndEventId = (callKey: string) => `${callKey}:bolna_call_end`;

/** Which calls.stage a Bolna status moves the call to. Bolna never reaches "confirmed": an answered, completed call is done. */
export function bolnaStageEffect(status: string, voicemail = false): { from: string[]; to: string } | null {
  switch (status) {
    case "in-progress": return { from: ["queued"], to: "answered" };
    case "no-answer": case "busy": case "canceled": return { from: ["queued", "answered"], to: "no_response" };
    case "failed": return { from: ["queued", "answered"], to: "failed" };
    case "completed": return { from: ["queued", "answered", "confirmed"], to: voicemail ? "no_response" : "done" };
    default: return null;
  }
}

/** Shared-secret check: `Authorization: Bearer <secret>` or `?token=<secret>`. Constant time. */
export function bolnaWebhookAuthorized(secret: string, authHeader: string | null, queryToken: string | null): boolean {
  if (secret.length < 24) return false;
  const given = (authHeader ?? "").replace(/^Bearer\s+/i, "") || queryToken || "";
  if (!given) return false;
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(given), h(secret));
}
