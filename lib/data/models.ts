import { z } from "zod";
import { viewMatch } from "../medicines/draftMatch";
import { calculateQuantity, fmtFrac, parseDose, parseSchedule } from "../medicines/quantity";
import { ingredientById, medicineById } from "../medicines/registry";
import type { ScheduledDoseEvent } from "../schedule/engine";
import { LANGUAGE_CODES } from "../languages";
import { ConsultationSchema, SymptomEntrySchema, symptomsForSigning } from "../consultation";
import type { DraftMedicine, Language, Patient, Prescription } from "../types";

/**
 * Persistent domain models (Round 3 data foundation).
 *
 * The working objects the UI already edits stay as they are (`Patient`, `Prescription` + `DraftState` in lib/types.ts).
 * This module adds what persistence needs on top of them:
 *  - immutable, doctor-approved revision snapshots (`PrescriptionRevision`, `PrescriptionMedicine`)
 *  - scheduled dose events (Step 3, see lib/schedule) and contracts for later steps (`PatientResponse`, `FollowUpAlert`)
 *  - zod schemas used for server-side input validation.
 *
 * Field-name mapping to the Round 3 spec (kept to avoid churning working UI code):
 *   Patient.sex      -> gender
 *   Patient.language -> preferredLanguage
 *   Patient.consent  -> recordingConsent (latest encounter)
 */

export const SYNTHETIC_ENVIRONMENT = "demo-synthetic";

/** Stable, collision-resistant ids (crypto UUID where available). */
export function newId(prefix: string): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  const raw = c?.randomUUID ? c.randomUUID().replace(/-/g, "").slice(0, 20) : Array.from({ length: 20 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  return `${prefix}-${raw}`;
}

export const revisionDocId = (prescriptionId: string, revision: number) => `${prescriptionId}_r${revision}`;

// ---------------------------------------------------------------- approved revision snapshot

export type PrescriptionStatus = "draft" | "confirmed" | "superseded";
export type MedicineVerificationStatus = "catalog_match" | "doctor_verified_as_spoken" | "unverified";

/** Verified catalogue reference recorded at approval (identity only — no clinical data). */
export interface CatalogueRef {
  key: string; // "brand:dolo-650" | "med:paracetamol"
  medicineId: string;
  brandId: string | null;
  display: string;
  ingredients: { id: string; name: string; rxcui: string | null }[];
  strength: string | null; // documented strength of the referenced product, if any
  form: string | null;
  sources: { kind: string; publisher: string; identifier: string; url: string }[];
  matchKind: string;
  decision: "confirmed_by_doctor";
}

/** Exactly what the course-total arithmetic used, and its result. */
export interface QuantitySnapshot {
  status: "calculated" | "not_calculated";
  unitsPerDose: string | null; // "1", "½"
  unitType: string | null;
  schedule: { kind: string; dosesPerDay: number | null; slots: string | null; label: string | null };
  durationDays: number | null;
  total: string | null; // "4", "7½"
  totalLabel: string | null; // "4 tablets"
  expression: string | null; // "1 tablet × 2 times/day × 2 days = 4 tablets"
  reason: string | null; // why not calculated
  splitReview: boolean;
}

/** One medicine line exactly as the doctor approved it. Medically meaningful fields are kept separate. */
export interface PrescriptionMedicine {
  id: string;
  /** Name as dictated / entered on the draft line. */
  spokenName: string;
  /** Set only when the name matched the demo catalog or the doctor explicitly verified it as spoken. */
  verifiedName: string | null;
  ingredient: string | null;
  strength: string | null;
  /** Dosage form with provenance. A catalogue inference is stored only because the doctor confirmed that exact product. */
  dosageForm: string | null;
  dosageFormSource: "explicitly_dictated" | "verified_catalogue_inference_confirmed" | "doctor_selected" | "unresolved";
  doseQuantity: string | null;
  frequency: string | null;
  foodTiming: string | null;
  /** Only when dictated (or entered by the doctor). Never inferred. */
  route: string | null;
  durationDays: number | null;
  /** Literal transcript segment for this line. */
  sourceTranscript: string;
  verificationStatus: MedicineVerificationStatus;
  /** Name exactly as first dictated/transcribed (kept even if the doctor corrected it). */
  dictatedName: string;
  catalogueRef: CatalogueRef | null;
  quantity: QuantitySnapshot;
}

/**
 * Immutable snapshot of what the doctor approved. Exactly one document per (prescription, revision).
 * Only `status`, `supersededAt`, `supersededReason` and `patientAudio` change after creation.
 */
export interface PrescriptionRevision {
  id: string; // `${prescriptionId}_r${revision}`
  prescriptionId: string;
  patientId: string;
  revision: number; // 1, 2, 3 …
  status: Exclude<PrescriptionStatus, "draft">;
  fingerprint: string; // content fingerprint of the approved draft (lib/validate.fingerprint)
  /** The doctor-approved "Diagnosis / complaint" field, verbatim. */
  diagnosisOrComplaintText: string | null;
  /** Split out ONLY when explicitly labelled ("Complaint: …; Diagnosis: …"). Never inferred from free text. */
  complaints: string | null;
  diagnosis: string | null;
  medicines: PrescriptionMedicine[];
  instructions: string[]; // per-medicine instruction lines derived from the approved fields
  advice: string[];
  followUp: { afterDays: number | null };
  /** Consultation symptoms the DOCTOR confirmed, with their evidence quotes. Proposed/unreviewed ones are never included. Absent on older revisions. */
  symptoms?: { id: string; text: string; origin: "extracted" | "doctor"; recordingId: string | null; evidence: { turn: number; speaker: "doctor" | "patient" | "other"; quote: string }[] }[];
  confirmedBy: { doctorName: string; doctorLabel: string };
  confirmedAt: string;
  createdAt: string;
  updatedAt: string;
  supersededAt: string | null;
  supersededReason: "reopened_for_edit" | "edited_after_confirmation" | null;
  /** Patient instruction audio generated for THIS revision (metadata only — audio bytes stay on the device). */
  patientAudio: Partial<Record<Language, PatientAudioRef>>;
  idempotencyKey: string | null;
  synthetic: true;
}

export interface PatientAudioRef {
  language: Language;
  provider: "elevenlabs";
  model: string;
  voiceId: string;
  chars: number;
  createdAt: string;
  storage: "device-only";
}

// ---------------------------------------------------------------- later-step contracts (no scheduling yet)

/**
 * A planned administration (schedule status only). Patient responses (PatientResponse) and message delivery
 * (DispatchAttempt) are separate records — scheduling or delivering a reminder never marks a dose taken.
 */
export type DoseEvent = ScheduledDoseEvent;
export type DoseEventStatus = ScheduledDoseEvent["status"];

export type PatientResponseValue = "taken" | "not_taken" | "need_help";
export type ResponseChannel = "simulated" | "web" | "whatsapp" | "ivr" | "sms";
export interface PatientResponse {
  id: string;
  doseEventId: string | null; // null for a general follow-up check-in not tied to one dose
  patientId: string;
  prescriptionId: string | null;
  response: PatientResponseValue;
  responseChannel: ResponseChannel;
  respondedAt: string;
  /** Provider message that carried the reply (idempotency + audit), when it came from a messaging channel. */
  providerMessageId?: string;
  intent?: "TAKEN" | "NOT_YET" | "NEED_HELP";
  synthetic: true;
}

/**
 * Minimal, verified record of one webhook notification (inbound message or delivery-status transition).
 * Never stores message text or phone numbers; adherence lives in PatientResponse, delivery in providerStatus.
 */
export interface ChannelEvent {
  id: string; // "wa_msg_<providerMessageId>" | "wa_st_<providerMessageId>_<status>" — deterministic => idempotent
  provider: "whatsapp";
  providerMessageId: string;
  eventType: "inbound_message" | "message_status";
  messageType: string | null;
  providerStatus: string | null; // sent | delivered | read | failed — delivery only, never adherence
  senderHash: string | null; // keyed hash of the phone number
  patientId: string | null;
  doseEventId: string | null;
  prescriptionId: string | null;
  prescriptionRevision: number | null;
  intent: "TAKEN" | "NOT_YET" | "NEED_HELP" | "UNKNOWN" | null;
  processingStatus:
    | "response_recorded" | "unmatched" | "needs_clarification" | "unsupported_message_type"
    | "rejected_invalid_reference" | "rejected_wrong_patient" | "rejected_no_consent" | "rejected_superseded" | "status_recorded";
  responseId: string | null;
  alertId: string | null;
  errorCodes: number[];
  providerTimestamp: string | null;
  receivedAt: string;
  synthetic: true;
}

export type FollowUpAlertReason = "need_help" | "missed_doses" | "patient_reported_attention";
export type FollowUpAlertStatus = "open" | "acknowledged" | "resolved";
export interface FollowUpAlert {
  id: string;
  patientId: string;
  prescriptionId: string;
  reason: FollowUpAlertReason;
  status: FollowUpAlertStatus;
  createdAt: string;
  resolvedAt: string | null;
  synthetic: true;
}

// ---------------------------------------------------------------- snapshot builder

/** "Complaint: X; Diagnosis: Y" (AI extraction format). Free text from the offline parser is left unsplit. */
function splitLabelled(text: string | null): { complaints: string | null; diagnosis: string | null } {
  if (!text) return { complaints: null, diagnosis: null };
  const c = /(?:^|;\s*)Complaint:\s*([^;]+)/i.exec(text)?.[1]?.trim() ?? null;
  const d = /(?:^|;\s*)Diagnosis:\s*([^;]+)/i.exec(text)?.[1]?.trim() ?? null;
  return { complaints: c, diagnosis: d };
}

function medicineSnapshot(m: DraftMedicine): PrescriptionMedicine {
  const v = viewMatch(m);
  const ref = v.resolved && v.effective && !m.nameVerified ? v.effective : null;
  const med = medicineById(ref?.medicineId);
  const verificationStatus: MedicineVerificationStatus = ref ? "catalog_match" : m.nameVerified ? "doctor_verified_as_spoken" : "unverified";
  const q = calculateQuantity(m);
  const dose = parseDose(m.dose);
  const sched = parseSchedule(m.frequency);
  const catalogueRef: CatalogueRef | null = ref && med ? {
    key: ref.key, medicineId: ref.medicineId, brandId: ref.brandId, display: ref.display,
    ingredients: med.ingredientIds.map((id) => ({ id, name: ingredientById(id)?.name ?? id, rxcui: ingredientById(id)?.rxnorm?.rxcui ?? null })),
    strength: ref.strength, form: ref.form,
    sources: ref.sources.map(({ kind, publisher, identifier, url }) => ({ kind, publisher, identifier, url })),
    matchKind: ref.kind, decision: "confirmed_by_doctor",
  } : null;
  return {
    id: m.id,
    spokenName: m.name ?? "",
    dictatedName: m.match?.spokenName || m.name || "",
    verifiedName: verificationStatus === "unverified" ? null : m.name,
    ingredient: med ? med.ingredientIds.map((id) => ingredientById(id)?.name ?? id).join(" + ") : null,
    strength: m.strength,
    dosageForm: m.dosageForm ?? null,
    dosageFormSource: !m.dosageForm ? "unresolved"
      : m.dosageFormSource === "verified_catalogue_inference" ? "verified_catalogue_inference_confirmed"
      : m.dosageFormSource ?? "explicitly_dictated",
    doseQuantity: m.dose,
    frequency: m.frequency,
    foodTiming: m.timing,
    route: m.route ?? null,
    durationDays: m.duration_days,
    sourceTranscript: m.spoken,
    verificationStatus,
    catalogueRef,
    quantity: {
      status: q.status,
      unitsPerDose: dose?.qty ? fmtFrac(dose.qty) : null,
      unitType: dose?.unit ?? null,
      schedule: { kind: sched.kind, dosesPerDay: sched.kind === "fixed" ? sched.dosesPerDay : null, slots: sched.kind === "slots" ? sched.pattern : null, label: sched.label ?? null },
      durationDays: m.duration_days,
      total: q.status === "calculated" ? fmtFrac(q.total) : null,
      totalLabel: q.status === "calculated" ? q.totalLabel : null,
      expression: q.status === "calculated" ? q.expression : null,
      reason: q.status === "not_calculated" ? q.message : null,
      splitReview: q.status === "calculated" && q.splitReview,
    },
  };
}

const instructionLine = (m: PrescriptionMedicine) =>
  [m.verifiedName ?? m.spokenName, m.strength, m.doseQuantity, m.frequency, m.foodTiming, m.route, m.durationDays ? `for ${m.durationDays} days` : null, m.quantity.totalLabel ? `total ${m.quantity.totalLabel}` : null].filter(Boolean).join(" · ");

/** Build the immutable approval snapshot from the working draft. Deep-copies everything. */
export function buildRevision(
  rx: Pick<Prescription, "id" | "patientId" | "draft">,
  args: { revision: number; fingerprint: string; confirmedAt: string; doctorName: string; doctorLabel: string; idempotencyKey: string | null },
): PrescriptionRevision {
  const dx = rx.draft.diagnosis?.trim() || null;
  const medicines = rx.draft.medicines.map(medicineSnapshot);
  return {
    id: revisionDocId(rx.id, args.revision),
    prescriptionId: rx.id,
    patientId: rx.patientId,
    revision: args.revision,
    status: "confirmed",
    fingerprint: args.fingerprint,
    diagnosisOrComplaintText: dx,
    ...splitLabelled(dx),
    medicines,
    instructions: medicines.map(instructionLine),
    advice: [...rx.draft.advice],
    followUp: { afterDays: rx.draft.follow_up_days },
    symptoms: symptomsForSigning(rx.draft),
    confirmedBy: { doctorName: args.doctorName, doctorLabel: args.doctorLabel },
    confirmedAt: args.confirmedAt,
    createdAt: args.confirmedAt,
    updatedAt: args.confirmedAt,
    supersededAt: null,
    supersededReason: null,
    patientAudio: {},
    idempotencyKey: args.idempotencyKey,
    synthetic: true,
  };
}

// ---------------------------------------------------------------- server-side input validation

const str = (max: number) => z.string().max(max);
const nstr = (max: number) => z.string().max(max).nullable();
export const IdSchema = z.string().regex(/^[a-z]{1,4}-[a-z0-9-]{3,48}$/, "Invalid id");
const ShortId = z.string().regex(/^[A-Za-z0-9_-]{1,48}$/);
const Iso = z.string().datetime({ offset: true });

export const PatientInputSchema = z.object({
  id: IdSchema,
  name: str(80).trim().min(2),
  age: z.number().int().min(0).max(120).nullable(),
  sex: z.enum(["F", "M", "Other"]),
  language: z.enum(LANGUAGE_CODES),
  phone: z.string().max(20).regex(/^$|^\+?[\d\s-]{8,16}$/, "Invalid synthetic phone"),
  consent: z.boolean(),
  communicationConsent: z.boolean().optional(),
});

const ClarificationSchema = z.object({
  field: z.enum(["name", "strength", "dose", "frequency", "timing", "duration_days"]),
  literal: str(300),
  reason: str(300),
});

export const DraftMedicineSchema = z.object({
  id: ShortId,
  name: nstr(120),
  strength: nstr(60),
  dose: nstr(60),
  frequency: nstr(80),
  timing: nstr(60),
  duration_days: z.number().int().positive().max(3650).nullable(),
  catalogId: nstr(40),
  nameVerified: z.boolean(),
  spoken: str(600),
  clarify: z.array(ClarificationSchema).max(10),
  notes: z.array(str(400)).max(20),
  dosageForm: nstr(30).optional(),
  dosageFormSource: z.enum(["explicitly_dictated", "verified_catalogue_inference", "doctor_selected", "unresolved"]).optional(),
  route: nstr(30).optional(),
  match: z.object({
    spokenName: str(200),
    selected: z.string().regex(/^(brand|med):[a-z0-9+-]{1,60}$/).nullable(),
    decision: z.enum(["pending", "confirmed", "rejected"]),
    rejected: z.array(z.string().regex(/^(brand|med|family):[a-z0-9+-]{1,60}$/)).max(20),
  }).optional(),
});

export const DraftStateSchema = z.object({
  diagnosis: nstr(300),
  medicines: z.array(DraftMedicineSchema).max(30),
  advice: z.array(str(300)).max(20),
  follow_up_days: z.number().int().positive().max(3650).nullable(),
  symptoms: z.array(SymptomEntrySchema).max(20).optional(),
});

const ChangeRecordSchema = z.object({
  id: ShortId,
  at: Iso,
  medId: ShortId.nullable(),
  field: str(40),
  before: str(300),
  after: str(300),
  via: z.enum(["voice/text correction", "inline edit"]),
  seen: z.boolean(),
});

export const PrescriptionCreateSchema = z.object({
  id: IdSchema,
  patientId: IdSchema,
  source: z.enum(["sample", "microphone", "elevenlabs", "typed"]),
  stt: z.object({ provider: z.literal("elevenlabs"), model: str(60), languageCode: nstr(10), fallbackUsed: z.boolean() }).optional(),
  extraction: z.object({ provider: z.literal("gemini"), model: str(60), latencyMs: z.number().min(0).max(600_000), languages: z.array(str(10)).max(10) }).optional(),
  parser: z.enum(["deterministic", "ai"]),
  transcriptRaw: str(5000),
  transcriptEdited: str(5000),
  draft: DraftStateSchema,
  /** Consented diarized recordings (consent per recording, transcript, roles). Never any audio. */
  consultation: ConsultationSchema.optional(),
  unplaced: z.array(str(600)).max(30),
  parserNotes: z.array(str(600)).max(40),
});

/** Fields the doctor may change on a working draft. Status and confirmation are NEVER client-writable. */
export const DraftPatchSchema = z.object({
  draft: DraftStateSchema.optional(),
  acknowledged: z.array(str(200)).max(100).optional(),
  changes: z.array(ChangeRecordSchema).max(200).optional(),
}).strict();

export const ConfirmRequestSchema = z.object({
  /** Fingerprint of the content the doctor reviewed. A mismatch means the stored draft differs: refuse. */
  expectedFingerprint: z.string().regex(/^[0-9a-f]{8}$/),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
});

export const FollowUpSchema = z.object({ status: z.enum(["none", "better", "attention", "resolved"]) });

export const AudioRefSchema = z.object({
  revision: z.number().int().positive(),
  fingerprint: z.string().regex(/^[0-9a-f]{8}$/),
  language: z.enum(LANGUAGE_CODES),
  model: str(60),
  voiceId: str(60),
  chars: z.number().int().min(0).max(100_000),
});

export const PatientResponseInputSchema = z.object({
  doseEventId: IdSchema.nullable(),
  patientId: IdSchema,
  prescriptionId: IdSchema.nullable(),
  response: z.enum(["taken", "not_taken", "need_help"]),
  responseChannel: z.enum(["simulated", "web", "whatsapp", "ivr", "sms"]),
});

export type PatientInput = z.infer<typeof PatientInputSchema>;
export type PrescriptionCreate = z.infer<typeof PrescriptionCreateSchema>;
export type DraftPatch = z.infer<typeof DraftPatchSchema>;
export type ConfirmRequest = z.infer<typeof ConfirmRequestSchema>;
export type AudioRefInput = z.infer<typeof AudioRefSchema>;
export type PatientResponseInput = z.infer<typeof PatientResponseInputSchema>;
export type { Patient, Prescription };
