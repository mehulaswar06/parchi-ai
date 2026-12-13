import { z } from "zod";
import type { ConsultationRecording, DiarizedTurn, DraftState, RecordingConsent, SpeakerRole, SymptomEntry } from "./types";

/**
 * Consultation capture (parchi-ai-arf). Pure and server-only-free so the browser, the API routes and the tests share it.
 *
 * Rules enforced here:
 *  - consent is a record PER RECORDING (who / when / what text version); nothing is recorded or transcribed without it;
 *  - diarized speaker labels are anonymous; the DOCTOR assigns roles;
 *  - symptoms are only what was said: each needs verbatim evidence inside a real turn, or it is discarded;
 *  - AI never diagnoses or judges; only doctor-"confirmed" symptoms reach the signed revision.
 */

export const CONSENT_NOTICE_VERSION = "consult-rec-v1";
export const CONSENT_SCOPE = "consultation_audio_transcription_and_symptom_extraction" as const;
/** Exactly what the doctor reads/shows the patient. Bump CONSENT_NOTICE_VERSION when this changes. */
export const CONSENT_NOTICE =
  "This conversation will be recorded and sent to a transcription service to be written down with speakers separated. The audio is not saved. Symptoms you mention will be listed as a draft for the doctor to check, correct and sign. You can say no, and recording stops whenever you ask.";

export const MAX_TURNS = 200;
export const MAX_SYMPTOMS = 20;
const MAX_TURN_CHARS = 2000;

// ------------------------------------------------------------------ consent (per recording)

/** What the browser must send with a diarized transcription request. The server refuses without it. */
export const ConsentInputSchema = z.object({
  recordingId: z.string().regex(/^rec-[a-z0-9]{6,32}$/),
  grantedBy: z.enum(["patient", "guardian"]),
  grantedAt: z.string().datetime({ offset: true }),
  noticeVersion: z.literal(CONSENT_NOTICE_VERSION),
}).strict();
export type ConsentInput = z.infer<typeof ConsentInputSchema>;

export const newRecordingId = () => `rec-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`.slice(0, 36);

export function buildConsent(input: ConsentInput, recordedBy: string): RecordingConsent {
  return { recordingId: input.recordingId, grantedBy: input.grantedBy, scope: CONSENT_SCOPE, noticeVersion: input.noticeVersion, grantedAt: input.grantedAt, recordedBy };
}

// ------------------------------------------------------------------ diarization -> turns

/** Subset of the ElevenLabs Scribe `words[]` item we rely on (docs: type = word | spacing | audio_event, speaker_id optional). */
export interface ScribeWord { text?: string; type?: string; start?: number | null; end?: number | null; speaker_id?: string | null }

const UNKNOWN_SPEAKER = "speaker_unknown";

/** Merge consecutive words from the same speaker into turns. Audio events ("[laughter]") are dropped; text is otherwise verbatim. */
export function wordsToTurns(words: ScribeWord[]): DiarizedTurn[] {
  const turns: DiarizedTurn[] = [];
  let cur: (DiarizedTurn & { _pendingSpace: string }) | null = null;
  for (const w of words) {
    if (typeof w.text !== "string") continue;
    if (w.type === "audio_event") continue;
    const speaker: string = w.speaker_id || cur?.speakerId || UNKNOWN_SPEAKER;
    if (w.type === "spacing") { if (cur) cur._pendingSpace += w.text; continue; }
    if (!w.text.trim()) continue;
    if (!cur || cur.speakerId !== speaker) {
      if (cur) turns.push(finish(cur));
      cur = { speakerId: speaker, text: w.text, start: w.start ?? null, end: w.end ?? null, _pendingSpace: "" };
    } else {
      cur.text += (cur._pendingSpace || " ") + w.text;
      cur._pendingSpace = "";
      cur.end = w.end ?? cur.end;
    }
  }
  if (cur) turns.push(finish(cur));
  return turns.slice(0, MAX_TURNS);
}
function finish(t: DiarizedTurn & { _pendingSpace: string }): DiarizedTurn {
  return { speakerId: t.speakerId, text: t.text.replace(/\s+/g, " ").trim().slice(0, MAX_TURN_CHARS), start: t.start, end: t.end };
}

export const speakerIds = (turns: DiarizedTurn[]) => [...new Set(turns.map((t) => t.speakerId))];

/** Roles are complete only when every speaker was assigned and both a doctor and a patient exist. */
export function rolesProblem(turns: DiarizedTurn[], roles: Record<string, SpeakerRole | undefined>): string | null {
  const ids = speakerIds(turns);
  if (!ids.length) return "The recording has no speech.";
  if (ids.some((id) => !roles[id])) return "Assign every speaker as doctor, patient or other.";
  const assigned = ids.map((id) => roles[id]);
  if (!assigned.includes("doctor")) return "Mark which speaker is the doctor.";
  if (!assigned.includes("patient")) return "Mark which speaker is the patient.";
  return null;
}

export const ROLE_LABEL: Record<SpeakerRole, string> = { doctor: "Doctor", patient: "Patient", other: "Other" };

/** Plain labelled transcript for display. */
export function renderTranscript(turns: DiarizedTurn[], roles: Record<string, SpeakerRole | undefined>): string {
  return turns.map((t) => `${roles[t.speakerId] ? ROLE_LABEL[roles[t.speakerId]!] : t.speakerId}: ${t.text}`).join("\n");
}

// ------------------------------------------------------------------ symptom extraction (model output -> validated entries)

export const ExtractedSymptomsSchema = z.object({
  symptoms: z.array(z.object({
    text: z.string().min(1).max(120),
    presence: z.enum(["reported", "denied"]),
    evidence: z.array(z.object({ turn_index: z.number().int().min(0), quote: z.string().min(1).max(500) })).max(5),
  })).max(60),
});
export type ExtractedSymptoms = z.infer<typeof ExtractedSymptomsSchema>;

/** Normalise for "was this really said?" across scripts and punctuation. */
export const normText = (s: string) => s.normalize("NFC").toLowerCase().replace(/[\s.,;:!?।'"“”‘’()\-–—…]+/g, " ").trim();

export interface SymptomValidation {
  symptoms: SymptomEntry[];
  /** Human-readable reasons something the model returned was dropped (never silently). */
  discarded: string[];
  /** Symptoms the patient/doctor said are ABSENT. Not listed as symptoms. */
  denied: string[];
}

/**
 * Turn raw model JSON into proposed symptoms. A symptom survives only if at least one evidence quote is a verbatim
 * substring of the turn it points at (after normalisation), and at least one quote is the patient's (not the doctor's) words. Evidence that fails is dropped; a symptom left with no
 * evidence is discarded. Everything returned is "proposed": the doctor must confirm it.
 */
export function validateSymptomExtraction(raw: unknown, turns: DiarizedTurn[], roles: Record<string, SpeakerRole | undefined>, recordingId: string | null, newId: () => string): SymptomValidation {
  const parsed = ExtractedSymptomsSchema.parse(raw);
  const out: SymptomEntry[] = [];
  const discarded: string[] = [];
  const denied: string[] = [];
  const seen = new Set<string>();
  const haystack = turns.map((t) => normText(t.text));

  for (const s of parsed.symptoms) {
    const text = s.text.trim().replace(/\s+/g, " ");
    if (s.presence === "denied") { denied.push(text); continue; }
    const evidence = s.evidence.flatMap((e) => {
      const turn = turns[e.turn_index];
      const q = normText(e.quote);
      if (!turn || q.length < 2 || !haystack[e.turn_index].includes(q)) return [];
      return [{ turn: e.turn_index, speaker: roles[turn.speakerId] ?? ("other" as SpeakerRole), quote: e.quote.trim() }];
    });
    // Symptoms come from the patient (or their guardian): a doctor's question ("Khansi ya ulti?") is not a reported symptom.
    if (evidence.length && !evidence.some((e) => e.speaker !== "doctor")) { discarded.push(`"${text}": only the doctor's words mention it, not the patient's.`); continue; }
    if (!evidence.length) { discarded.push(`"${text}": no quote from the conversation supports it.`); continue; }
    const key = normText(text);
    if (seen.has(key)) continue;
    if (out.length >= MAX_SYMPTOMS) { discarded.push(`"${text}": more than ${MAX_SYMPTOMS} symptoms; add it manually if needed.`); continue; }
    seen.add(key);
    out.push({ id: newId(), text, status: "proposed", origin: "extracted", extractedText: text, recordingId, evidence });
  }
  return { symptoms: out, discarded, denied };
}

// ------------------------------------------------------------------ doctor review + signing

export const confirmedSymptoms = (d: Pick<DraftState, "symptoms">): SymptomEntry[] => (d.symptoms ?? []).filter((s) => s.status === "confirmed" && s.text.trim());
export const pendingSymptoms = (d: Pick<DraftState, "symptoms">): SymptomEntry[] => (d.symptoms ?? []).filter((s) => s.status === "proposed");

/** Plain, stable view of the signed symptoms: id/text/evidence only. Used by the fingerprint and the revision. */
export const symptomsForSigning = (d: Pick<DraftState, "symptoms">) =>
  confirmedSymptoms(d).map((s) => ({ id: s.id, text: s.text.trim(), origin: s.origin, recordingId: s.recordingId ?? null, evidence: s.evidence.map((e) => ({ turn: e.turn, speaker: e.speaker, quote: e.quote })) }));

/** Copy of the draft where only doctor-confirmed symptoms remain. Proposed ones never enter a signed snapshot. */
export function withConfirmedSymptomsOnly(d: DraftState): DraftState {
  const copy = structuredClone(d);
  const kept = confirmedSymptoms(copy);
  if (kept.length) copy.symptoms = kept; else delete copy.symptoms;
  return copy;
}

/** Every evidence quote of a stored symptom still resolves against the recording it came from. */
export function evidenceResolves(s: SymptomEntry, recordings: Pick<ConsultationRecording, "recordingId" | "turns">[]): boolean {
  if (s.origin === "doctor") return true;
  const rec = recordings.find((r) => r.recordingId === s.recordingId);
  return !!rec && s.evidence.length > 0 && s.evidence.every((e) => !!rec.turns[e.turn] && normText(rec.turns[e.turn].text).includes(normText(e.quote)));
}

// ------------------------------------------------------------------ persisted-shape validation (server side)

export const SymptomEntrySchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,48}$/),
  text: z.string().max(200),
  status: z.enum(["proposed", "confirmed"]),
  origin: z.enum(["extracted", "doctor"]),
  extractedText: z.string().max(200).optional(),
  recordingId: z.string().max(40).nullable().optional(),
  evidence: z.array(z.object({ turn: z.number().int().min(0).max(MAX_TURNS), speaker: z.enum(["doctor", "patient", "other"]), quote: z.string().max(500) })).max(5),
});

export const ConsultationSchema = z.object({
  recordings: z.array(z.object({
    recordingId: z.string().max(40),
    consent: z.object({
      recordingId: z.string().max(40), grantedBy: z.enum(["patient", "guardian"]), scope: z.literal(CONSENT_SCOPE),
      noticeVersion: z.literal(CONSENT_NOTICE_VERSION), grantedAt: z.string().datetime({ offset: true }), recordedBy: z.string().max(120),
    }),
    turns: z.array(z.object({ speakerId: z.string().max(40), text: z.string().max(MAX_TURN_CHARS), start: z.number().nullable(), end: z.number().nullable() })).max(MAX_TURNS),
    roles: z.record(z.string().max(40), z.enum(["doctor", "patient", "other"])),
    durationSec: z.number().nullable(),
    languageCode: z.string().max(10).nullable(),
    model: z.string().max(60),
    diarized: z.boolean(),
    startedAt: z.string().datetime({ offset: true }),
    audioStored: z.literal(false),
    symptomExtraction: z.object({ provider: z.literal("gemini"), model: z.string().max(60), latencyMs: z.number().min(0), proposed: z.number().int().min(0), discarded: z.number().int().min(0) }).optional(),
  }).refine((r) => r.consent.recordingId === r.recordingId, "consent must belong to this recording")).max(10),
});
