"use client";

import { useSyncExternalStore } from "react";
import type { DraftState, Language, Patient, Prescription } from "./types";
import { fingerprint } from "./validate";
import { purgePatientAudio } from "./voice/patientAudio";
import { reopenOnServer } from "./confirmClient";
import { backfillRevision, planAudioRef, planConfirm, planDraftPatch, planReopen, type Rejection } from "./data/approval";
import { newId, type PrescriptionRevision } from "./data/models";
import { seedData } from "./data/seed";
import type { AcceptInput, MedicationSchedule, ScheduledDoseEvent } from "./schedule/engine";
import { planAccept, planPropose, planSkip } from "./schedule/plan";

/**
 * App data store with two EXPLICIT modes:
 *
 *  - "local": keyless demo. Records live only in this browser's localStorage (not shared across devices).
 *  - "cloud": the server has Postgres enabled and this browser holds a demo-access session. Postgres holds the
 *             one canonical copy; the browser keeps only an in-memory cache (nothing is written to localStorage).
 *
 * Both modes apply the same approval rules (lib/data/approval.ts). Synthetic data only; raw audio is never stored.
 */
export interface DB { version: 2; patients: Patient[]; prescriptions: Prescription[]; revisions: PrescriptionRevision[]; schedules: MedicationSchedule[]; doseEvents: ScheduledDoseEvent[] }

export type DataPhase = "detecting" | "ready" | "locked";
export interface DataState {
  mode: "local" | "cloud";
  phase: DataPhase;
  /** Server offers Postgres mode (whether or not this browser is using it). */
  cloudAvailable: boolean;
  environment: string | null;
  saving: number;
  syncError: string | null;
}

const KEY = "parchi:v1"; // kept for continuity of existing browser data (now stores DB version 2)
const BROWSER_ONLY = "parchi:browser-only";
const listeners = new Set<() => void>();
let cache: DB | null = null;
let state: DataState = { mode: "local", phase: "detecting", cloudAvailable: false, environment: null, saving: 0, syncError: null };
let detecting: Promise<void> | null = null;

const emit = () => listeners.forEach((l) => l());
const setState = (patch: Partial<DataState>) => { state = { ...state, ...patch }; emit(); };
const now = () => new Date().toISOString();

// ------------------------------------------------------------------ local (browser-only) persistence

function seedDB(): DB {
  const s = seedData();
  return { version: 2, ...s, doseEvents: [] };
}

/** v1 (pre-Round-3) data had no revisions: record each still-valid confirmation as revision 1. */
function migrate(raw: { version?: number; patients: Patient[]; prescriptions: Prescription[]; revisions?: PrescriptionRevision[]; schedules?: MedicationSchedule[]; doseEvents?: ScheduledDoseEvent[] }): DB {
  if (raw.version === 2 && raw.revisions) return { ...(raw as DB), schedules: raw.schedules ?? [], doseEvents: raw.doseEvents ?? [] };
  const revisions: PrescriptionRevision[] = [];
  const prescriptions = raw.prescriptions.map((rx) => {
    const b = backfillRevision(rx);
    if (!b) return rx;
    revisions.push(b.revision);
    return b.rx;
  });
  return { version: 2, patients: raw.patients, prescriptions, revisions, schedules: [], doseEvents: [] };
}

function loadLocal(): DB {
  try {
    const raw = window.localStorage.getItem(KEY);
    const db = raw ? migrate(JSON.parse(raw)) : seedDB();
    window.localStorage.setItem(KEY, JSON.stringify(db));
    return db;
  } catch {
    return seedDB();
  }
}

function commit(next: DB) {
  cache = next;
  if (state.mode === "local") {
    try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full or disabled: keep in memory */ }
  }
  emit();
}

// ------------------------------------------------------------------ cloud transport

type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; code: string; message: string };

async function api<T>(method: string, path: string, body?: unknown, keepalive = false): Promise<ApiResult<T>> {
  try {
    const res = await fetch(`/api/data${path}`, {
      method, keepalive, cache: "no-store", credentials: "same-origin",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const j = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, data: j as T };
    if (res.status === 401 && state.mode === "cloud") setState({ phase: "locked" });
    return { ok: false, status: res.status, code: j.code ?? "error", message: j.error ?? `Request failed (HTTP ${res.status}).` };
  } catch {
    return { ok: false, status: 0, code: "network", message: "Network error — could not reach the server." };
  }
}

let chain: Promise<unknown> = Promise.resolve();
/** Serialise cloud writes so they reach Postgres in the order the doctor made them. */
function enqueue<T>(op: () => Promise<ApiResult<T>>): Promise<ApiResult<T>> {
  setState({ saving: state.saving + 1 });
  const p = chain.then(op).then((r) => {
    setState({ saving: state.saving - 1 });
    if (!r.ok && r.status !== 401) {
      setState({ syncError: r.message });
      if (r.status !== 0) void refresh(); // reconcile with the canonical copy
    }
    return r;
  });
  chain = p.catch(() => undefined);
  return p;
}

/** Draft edits are debounced per prescription; content and metadata changes are tracked separately. */
const dirty = new Map<string, { draft: boolean; timer: ReturnType<typeof setTimeout> | null }>();
function scheduleSave(rxId: string, draftChanged: boolean) {
  if (state.mode !== "cloud") return;
  const d = dirty.get(rxId) ?? { draft: false, timer: null };
  d.draft ||= draftChanged;
  if (d.timer) clearTimeout(d.timer);
  d.timer = setTimeout(() => void flush(rxId), 600);
  dirty.set(rxId, d);
}
function flush(rxId: string, keepalive = false): Promise<unknown> {
  const d = dirty.get(rxId);
  if (!d) return chain;
  if (d.timer) clearTimeout(d.timer);
  dirty.delete(rxId);
  const rx = cache?.prescriptions.find((r) => r.id === rxId);
  if (!rx) return chain;
  const body = { ...(d.draft && { draft: rx.draft }), acknowledged: rx.acknowledged, changes: rx.changes };
  return enqueue(() => api<Writes>("PATCH", `/prescriptions/${rxId}`, body, keepalive)).then((r) => { if (r.ok) mergeWrites(r.data); });
}
const flushAll = (keepalive = false) => Promise.all([...dirty.keys()].map((id) => flush(id, keepalive)));

type Writes = { superseded?: PrescriptionRevision[]; schedules?: MedicationSchedule[]; doseEvents?: ScheduledDoseEvent[] };
const upsert = <T extends { id: string }>(list: T[], items: T[] | undefined) => {
  if (!items?.length) return list;
  const ids = new Set(items.map((x) => x.id));
  return [...list.filter((x) => !ids.has(x.id)), ...items];
};
/** Merge server-confirmed schedule/event writes into the cloud cache. */
function mergeWrites(w: Writes) {
  if (!cache) return;
  mergeRevisions(w.superseded);
  if (w.schedules?.length || w.doseEvents?.length) commit({ ...cache, schedules: upsert(cache.schedules, w.schedules), doseEvents: upsert(cache.doseEvents, w.doseEvents) });
}

function mergeRevisions(revs: PrescriptionRevision[] | undefined) {
  if (!cache || !revs?.length) return;
  const ids = new Set(revs.map((r) => r.id));
  commit({ ...cache, revisions: [...cache.revisions.filter((r) => !ids.has(r.id)), ...revs] });
}
function replaceRx(rx: Prescription) {
  if (!cache) return;
  commit({ ...cache, prescriptions: cache.prescriptions.map((r) => (r.id === rx.id ? rx : r)) });
}

type Snapshot = { environment: string; patients: Patient[]; prescriptions: Prescription[]; revisions: PrescriptionRevision[]; schedules: MedicationSchedule[]; doseEvents: ScheduledDoseEvent[] };
async function loadCloud(): Promise<boolean> {
  const r = await api<Snapshot>("GET", "/snapshot");
  if (!r.ok) {
    if (r.status !== 401) setState({ syncError: r.message });
    return false;
  }
  dirty.forEach((d) => d.timer && clearTimeout(d.timer));
  dirty.clear();
  cache = { version: 2, patients: r.data.patients, prescriptions: r.data.prescriptions, revisions: r.data.revisions, schedules: r.data.schedules ?? [], doseEvents: r.data.doseEvents ?? [] };
  setState({ mode: "cloud", phase: "ready", environment: r.data.environment });
  return true;
}

/** Re-read the canonical copy from Postgres (after an error, or on demand). */
async function refresh() {
  if (state.mode !== "cloud") return;
  await chain;
  await loadCloud();
}

function enterLocal(cloudAvailable: boolean) {
  state = { ...state, mode: "local", phase: "ready", cloudAvailable, environment: null, syncError: null };
  cache = loadLocal();
  emit();
}

async function detect() {
  let status: { mode?: string; authorized?: boolean } = {};
  try { status = await (await fetch("/api/data/status", { cache: "no-store" })).json(); } catch { /* offline: local */ }
  if (status.mode !== "postgres") return enterLocal(false);
  if (sessionStorage.getItem(BROWSER_ONLY) === "1") return enterLocal(true);
  state = { ...state, mode: "cloud", cloudAvailable: true };
  if (status.authorized && (await loadCloud())) return;
  setState({ mode: "cloud", phase: "locked" });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  detecting ??= detect();
  const onStorage = (e: StorageEvent) => { if (state.mode === "local" && e.key === KEY) { cache = loadLocal(); l(); } };
  const onHide = () => { if (state.mode === "cloud") void flushAll(true); };
  window.addEventListener("storage", onStorage);
  window.addEventListener("pagehide", onHide);
  return () => { listeners.delete(l); window.removeEventListener("storage", onStorage); window.removeEventListener("pagehide", onHide); };
};

/** Returns null during SSR / before the data mode is known, so pages can render a loading state. */
export function useDB(): DB | null {
  return useSyncExternalStore(subscribe, () => (state.phase === "ready" ? cache : null), () => null);
}

const serverState: DataState = { mode: "local", phase: "detecting", cloudAvailable: false, environment: null, saving: 0, syncError: null };
export function useDataState(): DataState {
  return useSyncExternalStore(subscribe, () => state, () => serverState);
}

/** Session / mode controls for the data-mode bar and access gate. */
export const dataMode = {
  async unlock(accessCode: string): Promise<string | null> {
    const r = await api("POST", "/session", { accessCode });
    if (!r.ok) return r.message;
    sessionStorage.removeItem(BROWSER_ONLY);
    state = { ...state, mode: "cloud", cloudAvailable: true };
    return (await loadCloud()) ? null : state.syncError ?? "Could not load cloud data.";
  },
  useBrowserOnly() { sessionStorage.setItem(BROWSER_ONLY, "1"); enterLocal(true); },
  async useCloud() { sessionStorage.removeItem(BROWSER_ONLY); detecting = detect(); await detecting; },
  async signOut() { await flushAll(); await chain; await api("DELETE", "/session"); cache = null; setState({ mode: "cloud", phase: "locked", syncError: null }); },
  async reload() { setState({ syncError: null }); await refresh(); },
};

// ------------------------------------------------------------------ actions (same API for both modes)

const db = () => cache ?? (state.mode === "local" ? (cache = loadLocal()) : (() => { throw new Error("Data is not loaded yet."); })());
const revisionsOf = (d: DB, rxId: string) => d.revisions.filter((r) => r.prescriptionId === rxId);
const schedulesOf = (d: DB, rxId: string) => d.schedules.filter((s) => s.prescriptionId === rxId);
const eventsOf = (d: DB, rxId: string) => d.doseEvents.filter((e) => e.prescriptionId === rxId);
/** Apply a planner's writes to the local DB (browser-only mode, and optimistic cloud updates). */
const applyWrites = (d: DB, w: { revisions?: PrescriptionRevision[]; schedules?: MedicationSchedule[]; doseEvents?: ScheduledDoseEvent[] }): DB =>
  ({ ...d, revisions: upsert(d.revisions, w.revisions), schedules: upsert(d.schedules, w.schedules), doseEvents: upsert(d.doseEvents, w.doseEvents) });
const applyRevisions = (d: DB, revs: PrescriptionRevision[]) => {
  const ids = new Set(revs.map((r) => r.id));
  return [...d.revisions.filter((r) => !ids.has(r.id)), ...revs];
};

export type ActionResult = { ok: true } | { ok: false; message: string; code: string };
const fail = (r: Rejection | { message: string; code: string }): ActionResult => ({ ok: false, message: r.message, code: r.code });

export const actions = {
  savePatient(p: Omit<Patient, "id" | "createdAt"> & { id?: string }): Patient {
    const d = db();
    const existing = p.id ? d.patients.find((x) => x.id === p.id) : undefined;
    const t = now();
    const patient: Patient = existing
      ? { ...existing, ...p, id: existing.id, updatedAt: t }
      : { ...p, id: newId("p"), communicationConsent: p.communicationConsent ?? false, createdAt: t, updatedAt: t };
    commit({ ...d, patients: existing ? d.patients.map((x) => (x.id === patient.id ? patient : x)) : [patient, ...d.patients] });
    if (state.mode === "cloud") {
      const { id, name, age, sex, language, phone, consent, communicationConsent } = patient;
      void enqueue(() => api("PUT", `/patients/${id}`, { id, name, age, sex, language, phone, consent, communicationConsent: !!communicationConsent }));
    }
    return patient;
  },

  createPrescription(input: Pick<Prescription, "patientId" | "source" | "stt" | "extraction" | "parser" | "transcriptRaw" | "transcriptEdited" | "draft" | "unplaced" | "parserNotes">): Prescription {
    const d = db();
    const t = now();
    const rx: Prescription = { ...input, id: newId("rx"), createdAt: t, updatedAt: t, status: "draft", revision: 0, acknowledged: [], changes: [], confirmation: null, followUp: { status: "none", at: null } };
    commit({ ...d, prescriptions: [rx, ...d.prescriptions] });
    if (state.mode === "cloud") {
      const { id, patientId, source, stt, extraction, parser, transcriptRaw, transcriptEdited, draft, unplaced, parserNotes } = rx;
      void enqueue(() => api("POST", "/prescriptions", { id, patientId, source, stt, extraction, parser, transcriptRaw, transcriptEdited, draft, unplaced, parserNotes }));
    }
    return rx;
  },

  /** Any content edit goes through here: it ALWAYS drops confirmation and supersedes the approved revision. */
  editDraft(id: string, fn: (d: DraftState) => DraftState, change?: Omit<Prescription["changes"][number], "id" | "at" | "seen">) {
    void purgePatientAudio(id); // any content edit invalidates generated patient audio
    const d = db();
    const rx = d.prescriptions.find((r) => r.id === id);
    if (!rx) return;
    if (rx.status === "confirmed") reopenOnServer(id); // server store stops serving the old revision too
    const changes = change ? [...rx.changes, { ...change, id: newId("c").slice(2, 14), at: now(), seen: false }] : rx.changes;
    const plan = planDraftPatch(rx, revisionsOf(d, id), eventsOf(d, id), { draft: fn(structuredClone(rx.draft)), changes }, now(), schedulesOf(d, id));
    if (!plan.ok) return;
    commit({ ...applyWrites(d, plan.writes), prescriptions: d.prescriptions.map((r) => (r.id === id ? plan.rx : r)) });
    scheduleSave(id, true);
  },

  /** Acknowledge a warning/blocker key on a draft (metadata only, never content). */
  acknowledge(id: string, key: string) {
    const d = db();
    commit({ ...d, prescriptions: d.prescriptions.map((rx) => (rx.id === id ? { ...rx, acknowledged: [...rx.acknowledged, key], updatedAt: now() } : rx)) });
    scheduleSave(id, false);
  },

  /** Doctor confirmation: validates, records an immutable revision, idempotent. */
  async confirm(id: string): Promise<ActionResult> {
    const d = db();
    const rx = d.prescriptions.find((r) => r.id === id);
    if (!rx) return { ok: false, code: "not_found", message: "Prescription not found." };
    const req = { expectedFingerprint: fingerprint(rx.draft), idempotencyKey: newId("k").slice(2) };
    if (state.mode === "local") {
      const plan = planConfirm(rx, revisionsOf(d, id), eventsOf(d, id), req, now(), schedulesOf(d, id));
      if (!plan.ok) return fail(plan);
      if (plan.writes.rx) commit({ ...applyWrites(d, plan.writes), prescriptions: d.prescriptions.map((r) => (r.id === id ? plan.writes.rx! : r)) });
      return { ok: true };
    }
    await flush(id);
    const r = await enqueue(() => api<{ prescription: Prescription; revision: PrescriptionRevision } & Writes>("POST", `/prescriptions/${id}/confirm`, req));
    if (!r.ok) return fail(r);
    replaceRx(r.data.prescription);
    mergeRevisions([...(r.data.superseded ?? []), r.data.revision]);
    mergeWrites({ schedules: r.data.schedules, doseEvents: r.data.doseEvents });
    setState({ syncError: null });
    return { ok: true };
  },

  /** Explicitly reopen a confirmed prescription for editing. The approved snapshot is kept (superseded). */
  reopen(id: string) {
    void purgePatientAudio(id);
    const d = db();
    const plan = planReopen(d.prescriptions.find((r) => r.id === id) ?? null, revisionsOf(d, id), eventsOf(d, id), now(), schedulesOf(d, id));
    if (!plan.ok) return;
    reopenOnServer(id);
    commit({ ...applyWrites(d, plan.writes), prescriptions: d.prescriptions.map((r) => (r.id === id ? plan.rx : r)) });
    if (state.mode === "cloud") void enqueue(() => api<Writes>("POST", `/prescriptions/${id}/reopen`)).then((r) => r.ok && mergeWrites(r.data));
  },

  // ---------------------------------------------------------------- reminder schedules (Step 3)

  /** Create pending schedules for a confirmed prescription that has none yet (e.g. confirmed before Step 3). */
  async proposeSchedules(rxId: string): Promise<ActionResult> {
    const d = db();
    if (state.mode === "local") {
      const p = planPropose(d.prescriptions.find((r) => r.id === rxId) ?? null, revisionsOf(d, rxId), schedulesOf(d, rxId), now());
      if (!p.ok) return fail(p);
      commit(applyWrites(d, { schedules: p.schedules }));
      return { ok: true };
    }
    const r = await enqueue(() => api<{ schedules: MedicationSchedule[] }>("POST", `/prescriptions/${rxId}/schedules`));
    if (!r.ok) return fail(r);
    mergeWrites({ schedules: r.data.schedules });
    return { ok: true };
  },

  /** Accept the proposed reminder windows (or adjusted times / start date / first-dose anchor). Idempotent. */
  async acceptSchedule(scheduleId: string, input: AcceptInput = {}): Promise<ActionResult> {
    const d = db();
    const sch = d.schedules.find((s) => s.id === scheduleId) ?? null;
    if (state.mode === "local") {
      const p = planAccept(sch, sch ? d.prescriptions.find((r) => r.id === sch.prescriptionId) ?? null : null, sch ? revisionsOf(d, sch.prescriptionId) : [], sch ? eventsOf(d, sch.prescriptionId) : [], input, now());
      if (!p.ok) return fail(p);
      commit(applyWrites(d, { schedules: p.schedules, doseEvents: p.events }));
      return { ok: true };
    }
    const r = await enqueue(() => api<{ schedule: MedicationSchedule; events: ScheduledDoseEvent[] }>("POST", `/schedules/${scheduleId}/accept`, input));
    if (!r.ok) return fail(r);
    mergeWrites({ schedules: [r.data.schedule], doseEvents: r.data.events });
    return { ok: true };
  },

  /** Skip reminders for one medicine (the prescription stays approved). */
  async skipSchedule(scheduleId: string): Promise<ActionResult> {
    const d = db();
    const sch = d.schedules.find((s) => s.id === scheduleId) ?? null;
    if (state.mode === "local") {
      const p = planSkip(sch, sch ? eventsOf(d, sch.prescriptionId) : [], now());
      if (!p.ok) return fail(p);
      commit(applyWrites(d, { schedules: p.schedules, doseEvents: p.events }));
      return { ok: true };
    }
    const r = await enqueue(() => api<{ schedule: MedicationSchedule; events: ScheduledDoseEvent[] }>("POST", `/schedules/${scheduleId}/skip`));
    if (!r.ok) return fail(r);
    mergeWrites({ schedules: [r.data.schedule], doseEvents: r.data.events });
    return { ok: true };
  },

  setFollowUp(id: string, status: Prescription["followUp"]["status"]) {
    const d = db();
    commit({ ...d, prescriptions: d.prescriptions.map((rx) => (rx.id === id ? { ...rx, followUp: { status, at: now() }, updatedAt: now() } : rx)) });
    if (state.mode === "cloud") void enqueue(() => api("POST", `/prescriptions/${id}/follow-up`, { status }));
  },

  /** Record which patient audio was generated for the approved revision (metadata only; audio stays on device). */
  recordPatientAudio(id: string, lang: Language, meta: { model: string; voiceId: string; chars: number }) {
    const d = db();
    const rx = d.prescriptions.find((r) => r.id === id);
    if (!rx?.confirmation?.revision) return;
    const input = { revision: rx.confirmation.revision, fingerprint: rx.confirmation.fingerprint, language: lang, ...meta };
    if (state.mode === "local") {
      const plan = planAudioRef(rx, revisionsOf(d, id), input, now());
      if (plan.ok) commit({ ...d, revisions: applyRevisions(d, [plan.revision]) });
      return;
    }
    void enqueue(() => api<{ revision: PrescriptionRevision }>("POST", `/prescriptions/${id}/audio`, input)).then((r) => r.ok && mergeRevisions([r.data.revision]));
  },

  deleteRx(id: string) {
    void purgePatientAudio(id);
    const d = db();
    commit({ ...d, prescriptions: d.prescriptions.filter((r) => r.id !== id) });
    if (state.mode === "cloud") { dirty.delete(id); void enqueue(() => api("DELETE", `/prescriptions/${id}`)); }
  },

  resetDemo() {
    if (state.mode === "local") return commit(seedDB());
    void enqueue(() => api<Snapshot>("POST", "/reset")).then((r) => {
      if (r.ok) commit({ version: 2, patients: r.data.patients, prescriptions: r.data.prescriptions, revisions: r.data.revisions, schedules: r.data.schedules ?? [], doseEvents: r.data.doseEvents ?? [] });
    });
  },
};

/** A prescription counts as confirmed only if the stored fingerprint still matches its content. */
export const isConfirmed = (rx: Prescription) => rx.status === "confirmed" && !!rx.confirmation && rx.confirmation.fingerprint === fingerprint(rx.draft);

export const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
