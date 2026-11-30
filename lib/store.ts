"use client";

import { useSyncExternalStore } from "react";
import { parseTranscript, uid } from "./parser";
import type { DraftState, Patient, Prescription } from "./types";
import { DEMO_DOCTOR } from "./types";
import { fingerprint } from "./validate";
import { purgePatientAudio } from "./voice/patientAudio";

/** localStorage-backed store. Synthetic data only; raw audio is never stored. */
export interface DB { version: 1; patients: Patient[]; prescriptions: Prescription[] }

const KEY = "parchi:v1";
const listeners = new Set<() => void>();
let cache: DB | null = null;

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

function seed(): DB {
  const patients: Patient[] = [
    { id: "p-sunita", name: "Sunita Devi (Synthetic)", age: 42, sex: "F", language: "hi", phone: "+91 90000 00001", consent: true, seeded: true, createdAt: hoursAgo(30) },
    { id: "p-ramesh", name: "Ramesh Patil (Synthetic)", age: 58, sex: "M", language: "mr", phone: "+91 90000 00002", consent: true, seeded: true, createdAt: hoursAgo(28) },
    { id: "p-asha", name: "Asha Kumari (Synthetic)", age: 27, sex: "F", language: "hi", phone: "", consent: false, seeded: true, createdAt: hoursAgo(2) },
  ];
  // One confirmed and one pending seeded record so the dashboard isn't empty. Both are clearly marked synthetic.
  const confirmedText = "Khansi aur sardi do din se. Cetirizine 10 mg ek goli raat ko khane ke baad, paanch din. Bhaap lena. Teen din baad dikhana.";
  const c = parseTranscript(confirmedText);
  const confirmed: Prescription = {
    id: "rx-seed-1", patientId: "p-ramesh", createdAt: hoursAgo(3), updatedAt: hoursAgo(3), status: "confirmed", source: "typed", parser: "deterministic",
    transcriptRaw: confirmedText, transcriptEdited: confirmedText, draft: c.draft, unplaced: [], parserNotes: c.notes, acknowledged: [], changes: [],
    confirmation: { doctorName: DEMO_DOCTOR.name, doctorLabel: DEMO_DOCTOR.label, at: hoursAgo(3), fingerprint: fingerprint(c.draft) },
    followUp: { status: "none", at: null }, seeded: true,
  };
  const pendingText = "Pet dard aur ulti. Pantoprazole 40 khali pet, roz ek baar. Halka khana khayein.";
  const p = parseTranscript(pendingText);
  const pending: Prescription = {
    id: "rx-seed-2", patientId: "p-sunita", createdAt: hoursAgo(1), updatedAt: hoursAgo(1), status: "draft", source: "typed", parser: "deterministic",
    transcriptRaw: pendingText, transcriptEdited: pendingText, draft: p.draft, unplaced: p.unplaced, parserNotes: p.notes, acknowledged: [], changes: [],
    confirmation: null, followUp: { status: "none", at: null }, seeded: true,
  };
  return { version: 1, patients, prescriptions: [pending, confirmed] };
}

function load(): DB {
  if (cache) return cache;
  try {
    const raw = window.localStorage.getItem(KEY);
    cache = raw ? (JSON.parse(raw) as DB) : seed();
    if (!raw) window.localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    cache = seed();
  }
  return cache!;
}

function commit(next: DB) {
  cache = next;
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full or disabled: keep in memory */ }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) { cache = null; l(); } };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(l); window.removeEventListener("storage", onStorage); };
};

/** Returns null during SSR / before hydration so pages can render a loading state. */
export function useDB(): DB | null {
  return useSyncExternalStore(subscribe, load, () => null);
}

export const actions = {
  savePatient(p: Omit<Patient, "id" | "createdAt"> & { id?: string }): Patient {
    const db = load();
    const existing = p.id ? db.patients.find((x) => x.id === p.id) : undefined;
    const patient: Patient = existing ? { ...existing, ...p, id: existing.id } : { ...p, id: `p-${uid()}`, createdAt: new Date().toISOString() };
    commit({ ...db, patients: existing ? db.patients.map((x) => (x.id === patient.id ? patient : x)) : [patient, ...db.patients] });
    return patient;
  },

  createPrescription(input: Pick<Prescription, "patientId" | "source" | "stt" | "extraction" | "parser" | "transcriptRaw" | "transcriptEdited" | "draft" | "unplaced" | "parserNotes">): Prescription {
    const db = load();
    const now = new Date().toISOString();
    const rx: Prescription = { ...input, id: `rx-${uid()}`, createdAt: now, updatedAt: now, status: "draft", acknowledged: [], changes: [], confirmation: null, followUp: { status: "none", at: null } };
    commit({ ...db, prescriptions: [rx, ...db.prescriptions] });
    return rx;
  },

  /** Any content edit goes through here: it ALWAYS drops confirmation (and therefore generated outputs). */
  editDraft(id: string, fn: (d: DraftState) => DraftState, change?: Omit<Prescription["changes"][number], "id" | "at" | "seen">) {
    void purgePatientAudio(id); // any content edit invalidates generated patient audio
    const db = load();
    commit({
      ...db,
      prescriptions: db.prescriptions.map((rx) =>
        rx.id !== id ? rx : {
          ...rx,
          draft: fn(structuredClone(rx.draft)),
          status: "draft",
          confirmation: null,
          reconfirmRequired: rx.reconfirmRequired || rx.status === "confirmed" || !!change,
          updatedAt: new Date().toISOString(),
          changes: change ? [...rx.changes, { ...change, id: uid(), at: new Date().toISOString(), seen: false }] : rx.changes,
        },
      ),
    });
  },

  patchRx(id: string, patch: Partial<Prescription>) {
    const db = load();
    commit({ ...db, prescriptions: db.prescriptions.map((rx) => (rx.id === id ? { ...rx, ...patch, updatedAt: new Date().toISOString() } : rx)) });
  },

  confirm(id: string) {
    const db = load();
    const rx = db.prescriptions.find((r) => r.id === id);
    if (!rx) return;
    actions.patchRx(id, { status: "confirmed", reconfirmRequired: false, changes: rx.changes.map((c) => ({ ...c, seen: true })), confirmation: { doctorName: DEMO_DOCTOR.name, doctorLabel: DEMO_DOCTOR.label, at: new Date().toISOString(), fingerprint: fingerprint(rx.draft) } });
  },

  /** Explicitly reopen a confirmed prescription for editing. Drops confirmation and all generated outputs. */
  reopen(id: string) {
    void purgePatientAudio(id);
    actions.patchRx(id, { status: "draft", confirmation: null, reconfirmRequired: true });
  },

  setFollowUp(id: string, status: Prescription["followUp"]["status"]) {
    actions.patchRx(id, { followUp: { status, at: new Date().toISOString() } });
  },

  deleteRx(id: string) {
    void purgePatientAudio(id);
    const db = load();
    commit({ ...db, prescriptions: db.prescriptions.filter((r) => r.id !== id) });
  },

  resetDemo() {
    commit(seed());
  },
};

/** A prescription counts as confirmed only if the stored fingerprint still matches its content. */
export const isConfirmed = (rx: Prescription) => rx.status === "confirmed" && !!rx.confirmation && rx.confirmation.fingerprint === fingerprint(rx.draft);

export const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
