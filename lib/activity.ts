/**
 * Pure shaping + formatting for the doctor activity view (no DB, no server-only) so it can be unit-checked with tsx.
 * The view model deliberately has NO phone numbers, codes, hashes or call SIDs: inbound sessions are numbered, calls are
 * identified only by an opaque key that the doctor-only /api/calls/result poll already uses.
 */
export type Tone = "neutral" | "green" | "amber" | "red" | "teal";

export interface RawCall { key: string; prescriptionId?: string; stage: string; twilioStatus: string | null; createdAt: Date; started: { kind?: string; doseEventId?: string } | null }
export interface RawCallEvent { callKey: string; type: string; createdAt: Date; payload?: unknown }
export interface RawAccessEvent { callSid: string; type: string; createdAt: Date }
export interface RawAssistance { id: string; channel: string; message: string | null; status: string; createdAt: Date; resolvedAt: Date | null }
export interface RawDose { id: string; medicineId: string; scheduledAt: Date | null; status: string; recordedAt: Date; medicineName: string | null; dose: string | null; current: boolean }

export interface TimelineItem { type: string; label: string; tone: Tone; at: string }
export interface CallView { key: string; kind: "reminder" | "followup"; direction: "incoming" | "outgoing"; prescriptionId: string | null; durationSeconds: number | null; concernSummary: string | null; helpRequested: boolean; callbackRequested: boolean; doseEventId: string | null; status: { label: string; tone: Tone; terminal: boolean }; startedAt: string; timeline: TimelineItem[] }
export interface AccessSession { n: number; channel: "call" | "whatsapp"; startedAt: string; outcome: { label: string; tone: Tone }; events: TimelineItem[] }
export interface AssistanceView { id: string; channel: string; message: string | null; open: boolean; createdAt: string; resolvedAt: string | null }
export interface DoseView { id: string; medicine: string; dose: string | null; scheduledAt: string | null; status: string; label: string; tone: Tone; recordedAt: string; remindable: boolean }
export interface AdherenceSummary { total: number; due: number; taken: number; notTaken: number; helpRequested: number; noResponse: number; pending: number; takenPercent: number | null }

const iso = (d: Date) => d.toISOString();

const CALL_EVENT_LABELS: Record<string, [string, Tone]> = {
  started: ["Call requested", "neutral"], no_response: ["No response", "amber"], call_ringing: ["Ringing", "neutral"], call_answered: ["Answered", "teal"],
  call_completed: ["Call ended", "neutral"], call_no_answer: ["Not answered", "amber"], call_busy: ["Line busy", "amber"], call_failed: ["Call failed", "red"], call_canceled: ["Canceled", "amber"],
  prescription_playback_completed: ["Instructions played in full", "green"], dose_reported_taken: ["Patient reported dose taken", "green"], dose_reported_not_taken: ["Patient reported dose not taken", "amber"],
  assistance_requested: ["Patient asked for help", "red"], assistance: ["Patient asked for help", "red"], poll_timeout: ["Status check timed out", "amber"], reminder_played: ["Reminder played", "teal"],
  dose_unavailable: ["Dose no longer available", "amber"], goodbye: ["Call ended without an answer", "amber"], failed: ["Could not place the call", "red"], answered: ["Answered", "teal"],
  conversation_connected: ["Conversation connected", "teal"], conversation_outcome: ["Conversation outcome saved", "green"], prescription_replay_requested: ["Instructions repeated", "teal"], callback_requested: ["Callback requested", "red"],
  call_duration: ["Duration recorded", "neutral"],
  pin_requested: ["Asked for PIN", "neutral"], pin_failed: ["Wrong PIN entered", "amber"], pin_incomplete: ["PIN not fully received", "neutral"], pin_verified: ["PIN verified", "teal"],
};
const ACCESS_EVENT_LABELS: Record<string, [string, Tone]> = {
  call_started: ["Patient called Parchi Suno", "neutral"], language: ["Chose a language", "neutral"], code_ok: ["Code accepted", "green"], code_not_found: ["Code not recognised", "amber"],
  code_expired: ["Code expired", "amber"], code_revoked: ["Code revoked", "amber"], code_locked: ["Code locked after too many tries", "red"], caller_locked: ["Caller locked after too many tries", "red"],
  audio_played: ["Instructions played", "green"], audio_unavailable: ["Audio unavailable", "red"], help_requested: ["Asked for help", "red"], max_tries: ["Ran out of tries", "red"],
  wa_sent: ["WhatsApp message sent", "teal"], wa_delivered: ["WhatsApp delivered", "green"], wa_read: ["WhatsApp read", "green"], wa_failed: ["WhatsApp failed", "red"], wa_voice_sent: ["WhatsApp voice note sent", "teal"],
};
const titleCase = (t: string) => { const s = t.replace(/_/g, " ").trim(); return s ? s[0].toUpperCase() + s.slice(1) : "Event"; };
export const callEventLabel = (type: string): [string, Tone] => CALL_EVENT_LABELS[type] ?? [titleCase(type), "neutral"];
export const accessEventLabel = (type: string): [string, Tone] => ACCESS_EVENT_LABELS[type] ?? [titleCase(type), "neutral"];

const byTime = <T extends { createdAt: Date }>(a: T, b: T) => a.createdAt.getTime() - b.createdAt.getTime();

/** Headline status for a call from calls.stage (+ Twilio's last status when the stage is still in flight). */
export function callStatus(stage: string, twilioStatus: string | null): { label: string; tone: Tone; terminal: boolean } {
  switch (stage) {
    case "done": return { label: "Completed", tone: "green", terminal: true };
    case "confirmed": return { label: "Patient confirmed", tone: "green", terminal: false };
    case "no_response": return { label: "No response", tone: "amber", terminal: true };
    case "failed": return { label: "Failed", tone: "red", terminal: true };
    case "answered": return { label: "Answered", tone: "teal", terminal: false };
    default:
      if (twilioStatus === "ringing") return { label: "Ringing", tone: "neutral", terminal: false };
      if (twilioStatus === "busy") return { label: "Line busy", tone: "amber", terminal: true };
      if (twilioStatus === "no-answer") return { label: "Not answered", tone: "amber", terminal: true };
      if (twilioStatus === "canceled") return { label: "Canceled", tone: "amber", terminal: true };
      return { label: "Calling", tone: "neutral", terminal: false };
  }
}

export function shapeCalls(calls: RawCall[], events: RawCallEvent[]): CallView[] {
  const evByCall = new Map<string, RawCallEvent[]>();
  for (const e of events) (evByCall.get(e.callKey) ?? evByCall.set(e.callKey, []).get(e.callKey)!).push(e);
  return [...calls].sort((a, b) => byTime(b, a)).map((c) => {
    const ev = (evByCall.get(c.key) ?? []).sort(byTime);
    const timeline = ev.map((e) => { const [label, tone] = callEventLabel(e.type); return { type: e.type, label, tone, at: iso(e.createdAt) }; });
    const outcome = ev.find((e) => e.type === "conversation_outcome")?.payload as { duration?: unknown; concernSummary?: unknown; helpRequested?: unknown; callbackRequested?: unknown } | undefined;
    const completed = ev.find((e) => e.type === "call_completed")?.payload as { duration?: unknown } | undefined;
    const durationEvent = ev.find((e) => e.type === "call_duration")?.payload as { duration?: unknown } | undefined;
    const reminder = c.started?.kind === "reminder";
    return { key: c.key, kind: reminder ? "reminder" : "followup", direction: c.started?.kind === "inbound" ? "incoming" : "outgoing", prescriptionId: c.prescriptionId ?? null,
      durationSeconds: typeof outcome?.duration === "number" ? outcome.duration : typeof durationEvent?.duration === "number" ? durationEvent.duration : typeof completed?.duration === "number" ? completed.duration : null,
      concernSummary: typeof outcome?.concernSummary === "string" ? outcome.concernSummary : null,
      helpRequested: outcome?.helpRequested === true || ev.some((e) => e.type === "assistance_requested" || e.type === "assistance"),
      callbackRequested: outcome?.callbackRequested === true || ev.some((e) => e.type === "callback_requested"),
      doseEventId: reminder ? c.started?.doseEventId ?? null : null, status: callStatus(c.stage, c.twilioStatus), startedAt: iso(c.createdAt), timeline };
  });
}

/** Groups inbound (Parchi Suno) and WhatsApp events by their provider id into numbered sessions; the id itself is never exposed. Newest session first. */
export function shapeAccess(events: RawAccessEvent[]): AccessSession[] {
  const groups = new Map<string, RawAccessEvent[]>();
  for (const e of events) (groups.get(e.callSid) ?? groups.set(e.callSid, []).get(e.callSid)!).push(e);
  const sessions = [...groups.values()].map((g) => g.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()))
    .sort((a, b) => a[0].createdAt.getTime() - b[0].createdAt.getTime());
  const shaped = sessions.map((g, i): AccessSession => {
    const items = g.map((e) => { const [label, tone] = accessEventLabel(e.type); return { type: e.type, label, tone, at: iso(e.createdAt) }; });
    const last = items[items.length - 1];
    const wa = g.some((e) => e.type.startsWith("wa_"));
    return { n: i + 1, channel: wa ? "whatsapp" : "call", startedAt: items[0].at, outcome: { label: last.label, tone: last.tone }, events: items };
  });
  return shaped.reverse();
}

/** Open requests first, then newest first within each group. */
export function shapeAssistance(rows: RawAssistance[]): AssistanceView[] {
  return [...rows].sort((a, b) => (a.status === "open" ? 0 : 1) - (b.status === "open" ? 0 : 1) || byTime(b, a))
    .map((r) => ({ id: r.id, channel: r.channel, message: r.message, open: r.status === "open", createdAt: iso(r.createdAt), resolvedAt: r.resolvedAt ? iso(r.resolvedAt) : null }));
}

const DOSE_LABELS: Record<string, [string, Tone]> = {
  pending: ["Pending", "neutral"], no_response: ["No response", "amber"], reported_taken: ["Taken", "green"], reported_not_taken: ["Not taken", "amber"],
  help_requested: ["Asked for help", "red"], superseded: ["Superseded", "neutral"],
};
export const doseStatusLabel = (status: string): [string, Tone] => DOSE_LABELS[status] ?? [titleCase(status), "neutral"];

/** Mirrors lib/calls/reminder.ts OPEN_DOSE_STATUSES (not imported: that module pulls call flow code into the browser bundle). */
export const isRemindable = (status: string, current: boolean) => current && (status === "pending" || status === "no_response");

/** Per-dose rows, soonest first. Doses of older revisions stay visible (status "Superseded") but cannot be called about. */
export function shapeDoses(rows: RawDose[]): DoseView[] {
  return [...rows].sort((a, b) => (a.scheduledAt?.getTime() ?? Infinity) - (b.scheduledAt?.getTime() ?? Infinity) || a.id.localeCompare(b.id)).map((d) => {
    const [label, tone] = doseStatusLabel(d.status);
    return { id: d.id, medicine: d.medicineName ?? "Medicine", dose: d.dose, scheduledAt: d.scheduledAt ? iso(d.scheduledAt) : null, status: d.status, label, tone, recordedAt: iso(d.recordedAt), remindable: isRemindable(d.status, d.current) };
  });
}

/** Adherence over doses that are due (scheduled time passed) and not superseded. takenPercent = reported taken / due; null when nothing is due. */
export function summarizeAdherence(doses: Pick<DoseView, "status" | "scheduledAt">[], now: Date): AdherenceSummary {
  const live = doses.filter((d) => d.status !== "superseded");
  const due = live.filter((d) => d.scheduledAt && new Date(d.scheduledAt).getTime() <= now.getTime());
  const n = (st: string, list = live) => list.filter((d) => d.status === st).length;
  const taken = n("reported_taken", due);
  return {
    total: live.length, due: due.length, taken, notTaken: n("reported_not_taken", due), helpRequested: n("help_requested", due), noResponse: n("no_response", due),
    pending: n("pending", due), takenPercent: due.length ? Math.round((taken / due.length) * 100) : null,
  };
}

export interface ActivityResponse { patientKnown: boolean; calls: CallView[]; access: AccessSession[]; assistance: AssistanceView[]; doses: DoseView[]; adherence: AdherenceSummary; generatedAt: string }
