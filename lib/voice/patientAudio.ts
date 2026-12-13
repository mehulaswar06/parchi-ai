"use client";

import { buildPatientScript, scriptToSpeech } from "../script";
import type { Language, Patient, Prescription } from "../types";
import { fingerprint } from "../validate";

/**
 * Reusable patient instruction audio (browser-side, no cloud storage).
 * Each clip is keyed by prescription id + revision (confirmation fingerprint) + language, so a clip
 * can only ever be served for the exact content the doctor confirmed. WhatsApp and Parchi Suno
 * integrations should call getPatientAudio() and never synthesize on their own.
 */
export interface PatientAudio {
  key: string;
  prescriptionId: string;
  revision: string; // confirmation fingerprint
  language: Language;
  createdAt: string;
  provider: "elevenlabs";
  model: string;
  voiceId: string;
  script: string;
  chars: number;
  latencyMs: number;
  mimeType: "audio/mpeg";
  blob: Blob;
}

const DB = "parchi-audio";
const STORE = "clips";
export const audioKey = (rxId: string, revision: string, lang: Language) => `${rxId}:${revision}:${lang}`;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB unavailable"));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { const s = req.result.createObjectStore(STORE, { keyPath: "key" }); s.createIndex("prescriptionId", "prescriptionId"); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(r ? (r.result as T) : undefined); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}

/** The revision a clip must match: the stored confirmation fingerprint, and only if content still matches it. */
export function currentRevision(rx: Prescription): string | null {
  if (rx.status !== "confirmed" || !rx.confirmation) return null;
  return rx.confirmation.fingerprint === fingerprint(rx.draft) ? rx.confirmation.fingerprint : null;
}

/** Reusable getter for WhatsApp / Parchi Suno: returns audio only for the current confirmed revision. */
export async function getPatientAudio(rx: Prescription, lang: Language): Promise<PatientAudio | null> {
  const rev = currentRevision(rx);
  if (!rev) return null;
  try { return (await tx<PatientAudio>("readonly", (s) => s.get(audioKey(rx.id, rev, lang)))) ?? null; } catch { return null; }
}

/** Remove clips for a prescription, except those matching `keepRevision` (if given). */
export async function purgePatientAudio(rxId: string, keepRevision?: string | null): Promise<number> {
  try {
    const all = (await tx<PatientAudio[]>("readonly", (s) => s.index("prescriptionId").getAll(rxId))) ?? [];
    const stale = all.filter((c) => c.revision !== keepRevision);
    if (stale.length) await tx("readwrite", (s) => { stale.forEach((c) => s.delete(c.key)); });
    return stale.length;
  } catch { return 0; }
}

/** The exact script that will be voiced (also shown to the doctor for review). */
export const patientSpeechScript = (rx: Prescription, patient: Pick<Patient, "name">, lang: Language) =>
  scriptToSpeech(buildPatientScript(rx.draft, patient, lang, { spoken: true }));

export class AudioGenerationError extends Error { constructor(message: string, public code: string) { super(message); } }

/** Explicit, doctor-triggered generation. Reuses an existing clip for the same revision+language instead of paying again. */
export async function generatePatientAudio(rx: Prescription, patient: Pick<Patient, "name">, lang: Language): Promise<{ audio: PatientAudio; reused: boolean }> {
  const rev = currentRevision(rx);
  if (!rev) throw new AudioGenerationError("This prescription is not confirmed (or changed after confirmation). Reconfirm first.", "not_confirmed");
  const existing = await getPatientAudio(rx, lang);
  if (existing) return { audio: existing, reused: true };

  // Full name (demo marker removed): the script greets the patient by name, after the call's PIN step.
  const firstName = patient.name.replace(/\s*\(synthetic\)\s*/i, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "Patient";
  const res = await fetch("/api/voice/synthesize", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      prescriptionId: rx.id, fingerprint: rev, language: lang, patientFirstName: firstName,
      draft: {
        diagnosis: rx.draft.diagnosis,
        medicines: rx.draft.medicines.map(({ name, strength, dose, frequency, timing, duration_days }) => ({ name, strength, dose, frequency, timing, duration_days })),
        advice: rx.draft.advice,
        follow_up_days: rx.draft.follow_up_days,
      },
    }),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new AudioGenerationError(j.error ?? `Audio generation failed (HTTP ${res.status}).`, j.code ?? "error");
  }
  const blob = await res.blob();
  const audio: PatientAudio = {
    key: audioKey(rx.id, rev, lang), prescriptionId: rx.id, revision: rev, language: lang,
    createdAt: new Date().toISOString(), provider: "elevenlabs",
    model: res.headers.get("x-parchi-tts-model") ?? "", voiceId: res.headers.get("x-parchi-tts-voice") ?? "",
    script: patientSpeechScript(rx, { name: firstName }, lang),
    chars: Number(res.headers.get("x-parchi-tts-chars") ?? 0), latencyMs: Number(res.headers.get("x-parchi-tts-latency-ms") ?? 0),
    mimeType: "audio/mpeg", blob: new Blob([blob], { type: "audio/mpeg" }),
  };
  await purgePatientAudio(rx.id, rev).catch(() => 0); // drop anything from older revisions
  try { await tx("readwrite", (s) => { s.put(audio); }); } catch { /* storage unavailable: still return for this session */ }
  return { audio, reused: false };
}
