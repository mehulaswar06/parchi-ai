import type { Medicine } from "./schema";
import type { Language } from "./languages";

export type { Language };
export type Sex = "F" | "M" | "Other";

export interface Patient {
  id: string;
  name: string;
  age: number | null;
  sex: Sex;
  language: Language;
  phone: string;
  /** Recording consent from the latest encounter (spec: recordingConsent). */
  consent: boolean;
  /** Consent to receive follow-up communication (spec: communicationConsent). Nothing is sent in this prototype. */
  communicationConsent?: boolean;
  seeded?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface Clarification {
  field: "name" | "strength" | "dose" | "frequency" | "timing" | "duration_days";
  literal: string; // exactly what the doctor said
  reason: string;
}

/** A medicine line in the working draft: schema fields + review metadata (never printed). */
export interface DraftMedicine extends Medicine {
  id: string;
  catalogId: string | null;
  nameVerified: boolean; // doctor explicitly accepted an unrecognised name as spoken
  spoken: string; // literal source segment
  clarify: Clarification[];
  notes: string[];
  /** Dosage form. Its provenance is in `dosageFormSource`; a catalogue proposal is never a confirmed fact by itself. */
  dosageForm?: string | null;
  dosageFormSource?: "explicitly_dictated" | "verified_catalogue_inference" | "doctor_selected" | "unresolved";
  /** Only when dictated ("muh se", "orally"). Never inferred. */
  route?: string | null;
  /** Catalogue matching state. Candidates are recomputed deterministically from the registry; only decisions are stored. */
  match?: MedicineMatchDecision;
}

export interface MedicineMatchDecision {
  /** The name exactly as first dictated / transcribed — preserved even after the doctor corrects the name. */
  spokenName: string;
  /** Candidate key in effect ("brand:dolo-650", "med:paracetamol") — an exact automatic match or the doctor's choice. */
  selected: string | null;
  decision: "pending" | "confirmed" | "rejected";
  /** Candidate keys the doctor rejected; never suggested again for this line. */
  rejected: string[];
}

/** Who a diarized speaker is. Assigned by the DOCTOR (speaker ids from the transcriber are anonymous: speaker_0, speaker_1...). */
export type SpeakerRole = "doctor" | "patient" | "other";

/** One uninterrupted stretch of speech by one speaker. `text` is verbatim from the transcriber. */
export interface DiarizedTurn {
  speakerId: string; // anonymous transcriber label, e.g. "speaker_0"
  text: string;
  start: number | null; // seconds
  end: number | null;
}

/** Where a symptom statement came from: a verbatim quote inside one turn of the recorded conversation. */
export interface SymptomEvidence {
  turn: number; // index into the recording's turns
  speaker: SpeakerRole; // role of that turn's speaker when extracted
  quote: string; // verbatim substring of the turn text
}

/**
 * A symptom exactly as said in the consultation. Never a diagnosis, severity or judgement.
 * "proposed" = extracted/added but not yet reviewed; only "confirmed" entries reach the signed revision.
 */
export interface SymptomEntry {
  id: string;
  text: string; // short plain wording; doctor-editable
  status: "proposed" | "confirmed";
  origin: "extracted" | "doctor";
  /** Text as extracted, kept when the doctor edits the wording. */
  extractedText?: string;
  recordingId?: string | null;
  evidence: SymptomEvidence[];
}

export interface DraftState {
  diagnosis: string | null;
  medicines: DraftMedicine[];
  advice: string[];
  follow_up_days: number | null;
  /** Consultation symptoms (parchi-ai-arf). Optional: absent on drafts without a recorded consultation. */
  symptoms?: SymptomEntry[];
}

/** Consent captured for ONE recording (never reused for another). */
export interface RecordingConsent {
  recordingId: string;
  grantedBy: "patient" | "guardian";
  /** What the person agreed to; fixed text version so the record says exactly what was shown. */
  scope: "consultation_audio_transcription_and_symptom_extraction";
  noticeVersion: string;
  grantedAt: string; // ISO time the doctor recorded the consent, before recording started
  recordedBy: string; // doctor identity label (DEMO_DOCTOR.name here)
}

/** One consented recording. No audio is kept: only consent + the diarized transcript the doctor can see. */
export interface ConsultationRecording {
  recordingId: string;
  consent: RecordingConsent;
  turns: DiarizedTurn[];
  roles: Record<string, SpeakerRole>; // speakerId -> role (doctor-assigned)
  durationSec: number | null;
  languageCode: string | null;
  model: string;
  diarized: boolean;
  startedAt: string;
  audioStored: false;
  symptomExtraction?: { provider: "gemini"; model: string; latencyMs: number; proposed: number; discarded: number };
}

export interface Consultation { recordings: ConsultationRecording[] }

export interface ChangeRecord {
  id: string;
  at: string;
  medId: string | null;
  field: string;
  before: string;
  after: string;
  via: "voice/text correction" | "inline edit";
  seen: boolean; // false until the doctor (re)confirms; drives the before/after highlight
}

export interface Confirmation {
  doctorName: string;
  doctorLabel: string;
  at: string;
  fingerprint: string;
  /** Approved revision number (immutable snapshot in PrescriptionRevision). Absent on pre-Round-3 data. */
  revision?: number;
}

export type RxStatus = "draft" | "confirmed";
export type FollowUpStatus = "none" | "better" | "attention" | "resolved";

export interface Prescription {
  id: string;
  patientId: string;
  createdAt: string;
  updatedAt: string;
  status: RxStatus;
  /** "microphone" = browser SpeechRecognition; "elevenlabs" = recorded audio transcribed server-side. */
  source: "sample" | "microphone" | "elevenlabs" | "typed";
  stt?: { provider: "elevenlabs"; model: string; languageCode: string | null; fallbackUsed: boolean };
  extraction?: { provider: "gemini"; model: string; latencyMs: number; languages: string[] };
  parser: "deterministic" | "ai";
  transcriptRaw: string;
  transcriptEdited: string;
  draft: DraftState;
  /** Consented, diarized consultation recordings (parchi-ai-arf). Written at creation; not patchable. */
  consultation?: Consultation;
  unplaced: string[]; // dictated sentences the parser could not place
  parserNotes: string[];
  acknowledged: string[];
  changes: ChangeRecord[];
  confirmation: Confirmation | null;
  followUp: { status: FollowUpStatus; at: string | null };
  reconfirmRequired?: boolean;
  /** Highest approved revision number (0 / absent = never confirmed). */
  revision?: number;
  /** Soft-deleted ("Discard"). Approved revisions are retained. */
  discardedAt?: string;
  seeded?: boolean;
}

export const DEMO_DOCTOR = {
  name: "Dr. Demo Sharma (Synthetic)",
  label: "Demo doctor identity · Reg. No. DEMO-0000 · not a real registration",
  clinic: "Demo Primary Health Centre",
  clinicLine: "Synthetic OPD · Parchi prototype",
};

export const SAMPLE_TRANSCRIPT =
  "Bukhar teen din se, throat infection. Paracetamol 650 din mein teen baar khane ke baad, paanch din. Azithromycin 500 ek baar roz, teen din. Garam paani se gargle. Paanch din baad dikhana.";

export const SAMPLE_CORRECTION = "Azithromycin teen din nahi, paanch din";
