/**
 * End-of-course follow-up (parchi-ai-aad): pure rules, no I/O, no server-only (unit-checked with tsx).
 *
 * At the end of a dosage course the patient is asked three things, once per course, over WhatsApp and a Bolna call:
 *   1. current condition            (better | same | worse)         - the PATIENT's own words, never assessed by Parchi
 *   2. do you need a doctor         (yes | no)
 *   3. were medicines taken regularly (yes | partly | no)
 * Answers are stored per channel exactly as given. Parchi never interprets symptoms, grades severity or diagnoses.
 * "Needs a doctor = yes" (or an emergency phrase on the call) is the only trigger for a doctor alert.
 *
 * Idempotency: one record per (prescription, revision) with a deterministic id, so a course is prepared at most once;
 * every outbound message/call is a separate attempt claimed (prepared -> sending) in a committed transaction BEFORE
 * the provider is called, and a "sending" attempt is never retried automatically (a duplicate call is worse than a missed one).
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { PrescriptionRevision } from "../data/models";
import type { Language } from "../languages";
import type { Patient, Prescription } from "../types";
import type { MedicationSchedule } from "./engine";

export type FollowUpQuestion = "condition" | "doctor" | "meds";
export const QUESTIONS: readonly FollowUpQuestion[] = ["condition", "doctor", "meds"];
export type Condition = "better" | "same" | "worse";
export type Regularity = "yes" | "partly" | "no";

/** Answers one channel collected. Every field is optional: a patient may answer only some questions. */
export interface FollowUpAnswers { condition?: Condition; needsDoctor?: boolean; tookRegularly?: Regularity }

export type FollowUpChannel = "whatsapp" | "voice";
/** wa_* = one WhatsApp template message per question (quick-reply buttons); voice = one Bolna call asking all three. */
export type AttemptKey = "wa_condition" | "wa_doctor" | "wa_meds" | "voice";
export const ATTEMPT_KEYS: readonly AttemptKey[] = ["wa_condition", "wa_doctor", "wa_meds", "voice"];
export const channelOf = (k: AttemptKey): FollowUpChannel => (k === "voice" ? "voice" : "whatsapp");
export const questionOf = (k: AttemptKey): FollowUpQuestion | null => (k === "wa_condition" ? "condition" : k === "wa_doctor" ? "doctor" : k === "wa_meds" ? "meds" : null);

export type FollowUpAttemptStatus = "prepared" | "sending" | "sent" | "failed" | "skipped";
export const MAX_FOLLOWUP_CLAIMS = 3;

export interface FollowUpAttempt {
  key: AttemptKey;
  status: FollowUpAttemptStatus;
  sendCount: number;
  claimedAt: string | null;
  sentAt: string | null;
  failedAt: string | null;
  /** WhatsApp message id / Bolna execution id. The ONLY binding from a webhook call to this follow-up (voice). */
  providerMessageId: string | null;
  errorCodes: string[];
  outcomeUnknown: boolean;
  skippedReason: string | null;
}

export interface VoiceOutcome {
  executionId: string;
  completedAt: string;
  summary: string | null;
  transcript: string | null;
  /** Emergency phrases the patient said (lib/emergency.ts). A flag for the doctor; never a judgement. */
  emergencyTerms: string[];
}

export interface CourseFollowUp {
  id: string; // cfu_<16 hex of sha256(prescriptionId|revision)> : deterministic, short enough for a button payload
  patientId: string;
  prescriptionId: string;
  prescriptionRevision: number;
  courseEndedAt: string;
  preparedAt: string;
  attempts: Record<AttemptKey, FollowUpAttempt>;
  answers: { whatsapp: FollowUpAnswers; voice: FollowUpAnswers };
  answeredAt: { whatsapp: string | null; voice: string | null };
  voice: VoiceOutcome | null;
  /** "needs_doctor" once any channel said yes / an emergency phrase was heard; never cleared by a later "no". */
  status: "open" | "needs_doctor";
  /** Set once the doctor-facing assistance request exists (healed by the worker sweep if the first attempt crashed). */
  assistanceRaisedAt: string | null;
  synthetic: true;
}

export const followUpId = (prescriptionId: string, revision: number) =>
  `cfu_${createHash("sha256").update(`${prescriptionId}|${revision}`).digest("hex").slice(0, 16)}`;

export const FOLLOWUP_MAX_AGE_DAYS = 3;

const blankAttempt = (key: AttemptKey): FollowUpAttempt => ({ key, status: "prepared", sendCount: 0, claimedAt: null, sentAt: null, failedAt: null, providerMessageId: null, errorCodes: [], outcomeUnknown: false, skippedReason: null });

export function buildFollowUp(rx: Pick<Prescription, "id" | "patientId">, revision: number, courseEndedAt: string, now: string): CourseFollowUp {
  return {
    id: followUpId(rx.id, revision), patientId: rx.patientId, prescriptionId: rx.id, prescriptionRevision: revision, courseEndedAt, preparedAt: now,
    attempts: Object.fromEntries(ATTEMPT_KEYS.map((k) => [k, blankAttempt(k)])) as Record<AttemptKey, FollowUpAttempt>,
    answers: { whatsapp: {}, voice: {} }, answeredAt: { whatsapp: null, voice: null }, voice: null, status: "open", assistanceRaisedAt: null, synthetic: true,
  };
}

// ------------------------------------------------------------------ course end

export type NotReady = "no_current_revision" | "rx_not_confirmed" | "no_consent" | "no_phone" | "course_not_ended" | "course_too_old";

/**
 * The course of the CURRENT approved revision has ended when none of its schedules is still pending/active and at least one
 * is "completed" (all events in the past). Cancelled / superseded / not-schedulable schedules do not count. A prescription
 * edited into a new revision supersedes the old schedules, so the old course never fires; the new revision is its own course.
 */
export function checkCourseEnded(
  a: { rx: Prescription | null; revisions: PrescriptionRevision[]; schedules: MedicationSchedule[]; patient: Patient | null },
  now: string, maxAgeDays = FOLLOWUP_MAX_AGE_DAYS,
): { ok: true; revision: number; courseEndedAt: string } | { ok: false; reason: NotReady } {
  const { rx, revisions, schedules, patient } = a;
  const current = revisions.find((r) => r.status === "confirmed");
  if (!rx || rx.discardedAt || rx.status !== "confirmed" || !rx.confirmation) return { ok: false, reason: "rx_not_confirmed" };
  if (!current || rx.confirmation.revision !== current.revision) return { ok: false, reason: "no_current_revision" };
  if (!patient || !patient.communicationConsent) return { ok: false, reason: "no_consent" };
  if (!patient.phone.replace(/\D/g, "")) return { ok: false, reason: "no_phone" };
  const mine = schedules.filter((s) => s.prescriptionRevision === current.revision);
  if (mine.some((s) => s.status === "active" || s.status === "pending_acceptance")) return { ok: false, reason: "course_not_ended" };
  const done = mine.filter((s) => s.status === "completed");
  if (!done.length) return { ok: false, reason: "course_not_ended" };
  const courseEndedAt = done.map((s) => s.updatedAt).sort().at(-1)!;
  if (Date.parse(now) - Date.parse(courseEndedAt) > maxAgeDays * 86_400_000) return { ok: false, reason: "course_too_old" };
  return { ok: true, revision: current.revision, courseEndedAt };
}

/** Still the live, approved course and a consenting patient? Re-checked when an attempt is claimed. */
export function checkSendable(f: CourseFollowUp, a: { rx: Prescription | null; revisions: PrescriptionRevision[]; patient: Patient | null }): { ok: true } | { ok: false; reason: NotReady } {
  const current = a.revisions.find((r) => r.status === "confirmed");
  if (!a.rx || a.rx.discardedAt || a.rx.status !== "confirmed" || !a.rx.confirmation) return { ok: false, reason: "rx_not_confirmed" };
  if (!current || current.revision !== f.prescriptionRevision || a.rx.confirmation.revision !== f.prescriptionRevision) return { ok: false, reason: "no_current_revision" };
  if (!a.patient || !a.patient.communicationConsent) return { ok: false, reason: "no_consent" };
  if (!a.patient.phone.replace(/\D/g, "")) return { ok: false, reason: "no_phone" };
  return { ok: true };
}

// ------------------------------------------------------------------ outbound port

/** Minimal payload: no medicine names, no clinical content. The agent / template asks fixed questions only. */
export interface OutboundFollowUp {
  followUpId: string;
  attemptKey: AttemptKey;
  to: string;
  language: Language;
  patientName: string;
}
export interface FollowUpSender {
  readonly channel: FollowUpChannel;
  send(m: OutboundFollowUp): Promise<{ providerMessageId: string }>;
}

// ------------------------------------------------------------------ answers

const QCODE: Record<FollowUpQuestion, string> = { condition: "c", doctor: "d", meds: "m" };
const QFROM = Object.fromEntries(Object.entries(QCODE).map(([k, v]) => [v, k as FollowUpQuestion])) as Record<string, FollowUpQuestion>;
const ALLOWED: Record<FollowUpQuestion, readonly string[]> = { condition: ["better", "same", "worse"], doctor: ["yes", "no"], meds: ["yes", "partly", "no"] };

/** Apply one question's raw answer to an answer set. Null when the value is not one of the allowed enums (nothing is guessed). */
export function withAnswer(cur: FollowUpAnswers, q: FollowUpQuestion, raw: string): FollowUpAnswers | null {
  const v = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!ALLOWED[q].includes(v)) return null;
  if (q === "condition") return cur.condition ? cur : { ...cur, condition: v as Condition };
  if (q === "meds") return cur.tookRegularly ? cur : { ...cur, tookRegularly: v as Regularity };
  // "yes" is sticky: a later "no" never retracts a request for a doctor.
  return cur.needsDoctor === true ? cur : { ...cur, needsDoctor: v === "yes" };
}

/** Bolna extracted_data keys the agent must return (configured in the Bolna dashboard). Strict enums; anything else is ignored. */
export const VOICE_KEYS = { condition: "condition", doctor: "needs_doctor", meds: "took_regularly" } as const;
const BOOL: Record<string, string> = { yes: "yes", true: "yes", no: "no", false: "no" };
export function parseVoiceAnswers(extracted: Record<string, string>): FollowUpAnswers {
  let out: FollowUpAnswers = {};
  for (const q of QUESTIONS) {
    const raw = extracted[VOICE_KEYS[q]];
    if (typeof raw !== "string") continue;
    const norm = q === "doctor" ? (BOOL[raw.trim().toLowerCase()] ?? raw) : raw;
    out = withAnswer(out, q, norm) ?? out;
  }
  return out;
}

export const hasAnyAnswer = (a: FollowUpAnswers) => a.condition !== undefined || a.needsDoctor !== undefined || a.tookRegularly !== undefined;
export const needsDoctor = (f: Pick<CourseFollowUp, "answers" | "voice">) =>
  f.answers.whatsapp.needsDoctor === true || f.answers.voice.needsDoctor === true || (f.voice?.emergencyTerms.length ?? 0) > 0;

export function statusOf(f: Pick<CourseFollowUp, "answers" | "voice">): CourseFollowUp["status"] { return needsDoctor(f) ? "needs_doctor" : "open"; }

/** Doctor-facing sentence for the assistance queue. Reports what the patient said; adds nothing. */
export function assistanceMessage(f: CourseFollowUp): string {
  const parts: string[] = [];
  const via = f.answers.voice.needsDoctor === true ? "call" : f.answers.whatsapp.needsDoctor === true ? "WhatsApp" : "call";
  parts.push((f.answers.whatsapp.needsDoctor || f.answers.voice.needsDoctor)
    ? `At the end of the course the patient said they need a doctor (${via}).`
    : "At the end of the course the patient said an emergency phrase on the follow-up call. Review the transcript.");
  for (const ch of ["whatsapp", "voice"] as const) {
    const a = f.answers[ch];
    const bits = [a.condition && `condition: ${a.condition}`, a.tookRegularly && `medicines taken regularly: ${a.tookRegularly}`].filter(Boolean);
    if (bits.length) parts.push(`${ch === "voice" ? "Call" : "WhatsApp"} - ${bits.join(", ")}.`);
  }
  return parts.join(" ");
}

// ------------------------------------------------------------------ signed button references (WhatsApp quick replies)

const B64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const mac = (body: string, secret: string) => createHmac("sha256", secret).update(`fu1:${body}`).digest("base64url").slice(0, 24);

/** Payload for one quick-reply button: signed and bound to ONE follow-up + question + answer. Kept short (< 100 chars). */
export function makeFollowUpRef(id: string, q: FollowUpQuestion, answer: string, secret: string): string {
  const body = B64(`${id}|${QCODE[q]}|${answer}`);
  return `fu1.${body}.${mac(body, secret)}`;
}
export const isFollowUpRef = (ref: string | null | undefined) => !!ref && ref.startsWith("fu1.");

export function readFollowUpRef(ref: string | null | undefined, secret: string): { id: string; q: FollowUpQuestion; answer: string } | null {
  if (!ref || ref.length > 200) return null;
  const m = /^fu1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{24})$/.exec(ref);
  if (!m || !secret) return null;
  const e = Buffer.from(mac(m[1], secret)), g = Buffer.from(m[2]);
  if (e.length !== g.length || !timingSafeEqual(e, g)) return null;
  const [id, qc, answer] = Buffer.from(m[1], "base64url").toString("utf8").split("|");
  const q = QFROM[qc];
  if (!id || !q || !answer || !ALLOWED[q].includes(answer)) return null;
  return { id, q, answer };
}
/** Buttons (answer codes) each WhatsApp template carries, in button order. The labels live in the Meta-approved template. */
export const WA_BUTTONS: Record<FollowUpQuestion, readonly string[]> = ALLOWED;
