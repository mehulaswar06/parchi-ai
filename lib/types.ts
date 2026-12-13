import type { Medicine } from "./schema";

export type Language = "hi" | "mr";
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

export interface DraftState {
  diagnosis: string | null;
  medicines: DraftMedicine[];
  advice: string[];
  follow_up_days: number | null;
}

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
  id: "demo-doctor",
  name: "Dr. Demo Sharma (Synthetic)",
  label: "Demo doctor identity · Reg. No. DEMO-0000 · not a real registration",
  clinic: "Demo Primary Health Centre",
  clinicLine: "Synthetic OPD · Parchi prototype",
};

export const SAMPLE_TRANSCRIPT =
  "Bukhar teen din se, throat infection. Paracetamol 650 din mein teen baar khane ke baad, paanch din. Azithromycin 500 ek baar roz, teen din. Garam paani se gargle. Paanch din baad dikhana.";

export const SAMPLE_CORRECTION = "Azithromycin teen din nahi, paanch din";
