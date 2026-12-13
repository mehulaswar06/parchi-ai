import { sql } from "drizzle-orm";
import { customType, index, uniqueIndex, integer, jsonb, pgTable, text, timestamp, boolean } from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer | string }>({
  dataType: () => "bytea",
  fromDriver: (v) => (Buffer.isBuffer(v) ? v : Buffer.from(String(v).replace(/^\\x/, ""), "hex")),
  toDriver: (v) => v,
});

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();

export const patients = pgTable("patients", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  age: integer("age"),
  sex: text("sex").notNull(), // "F" | "M" | "Other"
  language: text("language").notNull(), // a registry code (lib/languages): hi | mr | kn | en
  phone: text("phone").notNull(),
  consent: boolean("consent").notNull().default(false),
  seeded: boolean("seeded").notNull().default(false),
  createdAt: createdAt(),
});

export const prescriptions = pgTable("prescriptions", {
  id: text("id").primaryKey(),
  patientId: text("patient_id").notNull().references(() => patients.id),
  status: text("status").notNull().default("draft"), // "draft" | "confirmed"
  source: text("source").notNull(), // sample | microphone | elevenlabs | typed
  parser: text("parser").notNull(), // deterministic | ai
  transcriptRaw: text("transcript_raw").notNull().default(""),
  transcriptEdited: text("transcript_edited").notNull().default(""),
  draft: jsonb("draft").notNull(), // DraftState
  unplaced: jsonb("unplaced").notNull().default(sql`'[]'::jsonb`),
  parserNotes: jsonb("parser_notes").notNull().default(sql`'[]'::jsonb`),
  meta: jsonb("meta"), // stt / extraction provider info
  followUpStatus: text("follow_up_status").notNull().default("none"), // none | better | attention | resolved
  followUpAt: ts("follow_up_at"),
  /** Pointer to the live revision. Older revisions are "superseded" by definition (revisions rows are never updated). No FK: revisions reference prescriptions. */
  currentRevisionId: text("current_revision_id"),
  seeded: boolean("seeded").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [index("prescriptions_patient_idx").on(t.patientId)]);

/**
 * IMMUTABLE confirmed snapshots. Append-only: this module deliberately exposes only
 * insertRevision / getRevision / listRevisions. Never add an update or delete path;
 * the migration also installs a trigger that rejects UPDATE/DELETE at the DB level.
 */
export const revisions = pgTable("revisions", {
  id: text("id").primaryKey(),
  prescriptionId: text("prescription_id").notNull().references(() => prescriptions.id),
  version: integer("version").notNull(),
  snapshot: jsonb("snapshot").notNull(), // confirmed DraftState
  fingerprint: text("fingerprint").notNull(),
  doctorName: text("doctor_name").notNull(),
  doctorLabel: text("doctor_label").notNull(),
  confirmedAt: ts("confirmed_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("revisions_rx_version_uq").on(t.prescriptionId, t.version)]);

/** `code` holds the HMAC-SHA256 hash of the 6-digit code (never the plaintext). */
export const accessCodes = pgTable("access_codes", {
  code: text("code").primaryKey(),
  revisionId: text("revision_id").notNull().references(() => revisions.id),
  createdAt: createdAt(),
  expiresAt: ts("expires_at"),
  revokedAt: ts("revoked_at"),
});

export const audioClips = pgTable("audio_clips", {
  id: text("id").primaryKey(),
  prescriptionId: text("prescription_id").references(() => prescriptions.id),
  kind: text("kind").notNull(), // e.g. instructions | call_prompt
  language: text("language"),
  mimeType: text("mime_type").notNull().default("audio/mpeg"),
  data: bytea("data").notNull(),
  createdAt: createdAt(),
});

/**
 * Approved patient-instruction audio, one clip per (revision, language, audioVersion). Generated only from the
 * revision's stored script speech text. `scriptSha256` pins the clip to the exact text it was spoken from.
 * Rows are write-once (audioVersion bumps for a regeneration); served only for the latest confirmed revision.
 */
export const approvedAudio = pgTable("approved_audio", {
  id: text("id").primaryKey(),
  prescriptionId: text("prescription_id").notNull().references(() => prescriptions.id),
  revisionId: text("revision_id").notNull().references(() => revisions.id),
  revisionVersion: integer("revision_version").notNull(),
  language: text("language").notNull(), // a registry code (lib/languages): hi | mr | kn | en
  audioVersion: integer("audio_version").notNull().default(1),
  mimeType: text("mime_type").notNull().default("audio/mpeg"),
  data: bytea("data").notNull(),
  scriptSha256: text("script_sha256").notNull(),
  provider: text("provider").notNull().default("elevenlabs"),
  model: text("model").notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("approved_audio_key_uq").on(t.revisionId, t.language, t.audioVersion), index("approved_audio_rx_idx").on(t.prescriptionId)]);

export const calls = pgTable("calls", {
  key: text("key").primaryKey(),
  prescriptionId: text("prescription_id").notNull().references(() => prescriptions.id),
  to: text("to").notNull(),
  firstName: text("first_name").notNull(),
  callSid: text("call_sid").notNull().default(""),
  stage: text("stage").notNull().default("queued"), // queued | answered | done | no_input
  digit: text("digit"), // "1" | "2"
  attempts: integer("attempts").notNull().default(0),
  twilioStatus: text("twilio_status"), // last Twilio CallStatus seen by the poller / callback
  lastPolledAt: ts("last_polled_at"), // throttle for GET /Calls/{sid}
  createdAt: createdAt(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const callEvents = pgTable("call_events", {
  id: text("id").primaryKey(),
  callKey: text("call_key").notNull().references(() => calls.key),
  type: text("type").notNull(), // answered | digit | no_input | status ...
  payload: jsonb("payload"),
  createdAt: createdAt(),
}, (t) => [index("call_events_call_idx").on(t.callKey)]);

export const doseEvents = pgTable("dose_events", {
  id: text("id").primaryKey(),
  prescriptionId: text("prescription_id").notNull().references(() => prescriptions.id),
  medicineId: text("medicine_id").notNull(),
  scheduledAt: ts("scheduled_at"),
  status: text("status").notNull(), // taken | missed | skipped
  recordedAt: ts("recorded_at").notNull().defaultNow(),
}, (t) => [index("dose_events_rx_idx").on(t.prescriptionId)]);

export const assistanceRequests = pgTable("assistance_requests", {
  id: text("id").primaryKey(),
  prescriptionId: text("prescription_id").references(() => prescriptions.id),
  patientId: text("patient_id").references(() => patients.id),
  channel: text("channel").notNull(), // call | whatsapp | web
  message: text("message"),
  /** The call that raised it (transcript + recording live on its bolna_call_end event). Null for key-press / WhatsApp requests. No FK so a request outlives call housekeeping. */
  callKey: text("call_key"),
  /** Emergency phrase heard (lib/emergency.ts). A flag for ordering only; never a clinical judgement. urgentTerms = "|"-joined labels. */
  urgent: boolean("urgent").notNull().default(false),
  urgentTerms: text("urgent_terms"),
  status: text("status").notNull().default("open"), // open | resolved
  createdAt: createdAt(),
  resolvedAt: ts("resolved_at"),
}, (t) => [index("assistance_requests_open_idx").on(t.status, t.urgent, t.createdAt)]);

/**
 * Inbound "Parchi Suno" access log. Never holds a code or caller number: only HMAC hashes (codeHash / callerHash) so
 * failures can be counted per code and per caller. type: call_started | language | code_ok | code_not_found |
 * code_expired | code_revoked | code_locked | caller_locked | audio_played | audio_unavailable | help_requested | max_tries.
 */
export const accessEvents = pgTable("access_events", {
  id: text("id").primaryKey(),
  callSid: text("call_sid").notNull(),
  type: text("type").notNull(),
  codeHash: text("code_hash"),
  callerHash: text("caller_hash"),
  revisionId: text("revision_id").references(() => revisions.id),
  language: text("language"),
  createdAt: createdAt(),
}, (t) => [index("access_events_code_idx").on(t.codeHash, t.createdAt), index("access_events_caller_idx").on(t.callerHash, t.createdAt), index("access_events_rev_idx").on(t.revisionId)]);

/**
 * People other than the patient who may receive the patient's prescription on the patient's behalf (parchi-ai-whn).
 * Registered by the doctor with the patient's consent; a caregiver passes verification only with their number AND the
 * patient's PIN (lib/access/verify.ts). `patientId` has no FK: a caregiver can be registered before the patient's first
 * server-side confirmation (patients rows are written at confirm time). Removal is soft (removedAt) so it stays auditable.
 */
export const caregivers = pgTable("caregivers", {
  id: text("id").primaryKey(),
  patientId: text("patient_id").notNull(),
  name: text("name").notNull(),
  relationship: text("relationship").notNull(),
  phone: text("phone").notNull(),
  consent: boolean("consent").notNull().default(false),
  consentAt: ts("consent_at"),
  createdAt: createdAt(),
  removedAt: ts("removed_at"),
}, (t) => [index("caregivers_patient_idx").on(t.patientId)]);
