/**
 * Pure call-status logic (no DB, no server-only) so it can be unit-checked with tsx.
 *
 * Twilio trial accounts reject StatusCallback, so the server polls GET /Calls/{sid} (triggered by the dashboard's
 * polling of GET /api/calls/result) and turns each Twilio status into ONE call_events row.
 *
 * Playback rule: `prescription_playback_completed` is logged only when the menu webhook (?step=menu) arrives for a call whose
 * approved audio was actually served (a confirmed/replay/language_switch event with played=true). The TwiML is
 * <Play/> then <Gather/>, so that webhook can only fire after the <Play> has finished. `call_completed` (Twilio status)
 * never implies it: a call that ended without that webhook, or that was never answered, is NEVER marked heard/played.
 */
export const POLL_MIN_INTERVAL_MS = 2_000;
export const POLL_TIMEOUT_MS = 180_000;

export const TERMINAL_STATUSES = ["completed", "no-answer", "busy", "failed", "canceled"] as const;
export type TwilioCallStatus = "queued" | "initiated" | "ringing" | "in-progress" | "completed" | "no-answer" | "busy" | "failed" | "canceled";

const EVENT_FOR: Record<string, string> = {
  ringing: "call_ringing",
  "in-progress": "call_answered",
  completed: "call_completed",
  "no-answer": "call_no_answer",
  busy: "call_busy",
  failed: "call_failed",
  canceled: "call_canceled",
};

export const isTerminalStatus = (s: string | null | undefined) => !!s && (TERMINAL_STATUSES as readonly string[]).includes(s);

/** The event type for a Twilio status, or null for statuses that are not recorded (queued / initiated / unknown). */
export const eventTypeFor = (status: string): string | null => EVENT_FOR[status] ?? null;

/** Deterministic call_events.id: inserting it twice is a no-op, so each status is recorded at most once per call. */
export const statusEventId = (callKey: string, status: string) => `${callKey}:status:${status}`;
export const pollTimeoutEventId = (callKey: string) => `${callKey}:poll_timeout`;
export const playbackEventId = (callKey: string) => `${callKey}:playback_completed`;

/** Which calls.stage a Twilio status moves the call to, and from where. Stages: queued | answered | confirmed | done | no_response | failed. */
export function stageEffect(status: string): { from: string[]; to: string } | null {
  switch (status) {
    case "in-progress": return { from: ["queued"], to: "answered" };
    case "no-answer": case "busy": case "canceled": return { from: ["queued", "answered"], to: "no_response" };
    case "failed": return { from: ["queued", "answered"], to: "failed" };
    // Ended after the callee pressed 1 -> done. Ended without confirming -> no_response (never "heard").
    case "completed": return { from: ["confirmed"], to: "done" };
    default: return null;
  }
}
/** For "completed" when the call never confirmed. */
export const COMPLETED_UNCONFIRMED = { from: ["queued", "answered"], to: "no_response" } as const;

/** Decide whether this request should call Twilio. Pure so the throttle/timeout rules can be tested. */
export function pollDecision(c: { callSid: string; lastStatus: string | null; lastPolledAt: Date | null; createdAt: Date; timedOut: boolean; now: Date }):
  "skip_no_sid" | "skip_terminal" | "skip_timed_out" | "timeout" | "throttled" | "poll" {
  if (!c.callSid) return "skip_no_sid";
  if (isTerminalStatus(c.lastStatus)) return "skip_terminal";
  if (c.timedOut) return "skip_timed_out";
  if (c.now.getTime() - c.createdAt.getTime() > POLL_TIMEOUT_MS) return "timeout";
  if (c.lastPolledAt && c.now.getTime() - c.lastPolledAt.getTime() < POLL_MIN_INTERVAL_MS) return "throttled";
  return "poll";
}

/** Should a menu-step webhook record playback completion? Only if audio was really served and it was not recorded yet. */
export function shouldLogPlayback(events: { type: string; payload?: unknown }[]): boolean {
  if (events.some((e) => e.type === "prescription_playback_completed")) return false;
  return events.some((e) => ["confirmed", "replay", "language_switch"].includes(e.type) && (e.payload as { played?: boolean } | null)?.played === true);
}
