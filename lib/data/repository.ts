import type { Patient, Prescription } from "../types";
import {
  newId,
  type DoseEvent,
  type FollowUpAlert,
  type FollowUpAlertReason,
  type PatientInput,
  type PatientResponse,
  type PatientResponseInput,
  type PrescriptionCreate,
  type PrescriptionRevision,
  type AudioRefInput,
  type ConfirmRequest,
  type DraftPatch,
} from "./models";
import { planAudioRef, planConfirm, planDraftPatch, planReopen, notFound, type ConfirmPlan, type Rejection } from "./approval";
import { seedData } from "./seed";

/**
 * Repository layer.
 *
 * `StorageBackend` is the only thing a storage engine implements (Firestore, in-memory). All domain rules live in
 * `ParchiRepositories` + the pure planners in approval.ts, so every backend behaves identically.
 * One canonical record per entity: patients/{id}, prescriptions/{id}, prescriptionRevisions/{rxId}_r{n},
 * doseEvents/{id}, patientResponses/{id}, followUpAlerts/{id} — all inside one isolated environment namespace.
 */

export type DataMode = "firestore" | "memory";

/** Reads must all happen before writes (Firestore transaction rule); the repositories respect that ordering. */
export interface Tx {
  getPatient(id: string): Promise<Patient | null>;
  getPrescription(id: string): Promise<Prescription | null>;
  getRevisions(prescriptionId: string): Promise<PrescriptionRevision[]>;
  getDoseEvents(prescriptionId: string): Promise<DoseEvent[]>;
  getOpenAlerts(prescriptionId: string): Promise<FollowUpAlert[]>;
  putPatient(p: Patient): void;
  putPrescription(rx: Prescription): void;
  putRevision(r: PrescriptionRevision): void;
  putDoseEvent(e: DoseEvent): void;
  putAlert(a: FollowUpAlert): void;
  putResponse(r: PatientResponse): void;
}

export interface StorageBackend {
  readonly mode: DataMode;
  readonly environment: string;
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  listPatients(): Promise<Patient[]>;
  listPrescriptions(): Promise<Prescription[]>;
  listRevisions(): Promise<PrescriptionRevision[]>;
  listResponses(patientId: string): Promise<PatientResponse[]>;
  listAlerts(status?: FollowUpAlert["status"]): Promise<FollowUpAlert[]>;
  isSeeded(): Promise<boolean>;
  markSeeded(at: string): Promise<void>;
  /** Delete every record in this environment (synthetic demo environments only). */
  clear(): Promise<void>;
}

export type Result<T> = ({ ok: true } & T) | Rejection;

const nowIso = () => new Date().toISOString();
const byNewest = <T extends { createdAt: string }>(a: T, b: T) => b.createdAt.localeCompare(a.createdAt);

export class ParchiRepositories {
  constructor(readonly backend: StorageBackend, private clock: () => string = nowIso) {}

  get mode() { return this.backend.mode; }
  get environment() { return this.backend.environment; }

  // ------------------------------------------------------------ environment
  async seedIfEmpty(): Promise<boolean> {
    if (await this.backend.isSeeded()) return false;
    await this.writeSeed();
    return true;
  }

  async resetDemo(): Promise<void> {
    await this.backend.clear();
    await this.writeSeed();
  }

  private async writeSeed() {
    const s = seedData();
    await this.backend.transaction(async (tx) => {
      s.patients.forEach((p) => tx.putPatient(p));
      s.prescriptions.forEach((rx) => tx.putPrescription(rx));
      s.revisions.forEach((r) => tx.putRevision(r));
    });
    await this.backend.markSeeded(this.clock());
  }

  async snapshot() {
    const [patients, prescriptions, revisions] = await Promise.all([this.backend.listPatients(), this.backend.listPrescriptions(), this.backend.listRevisions()]);
    return {
      patients: patients.sort(byNewest),
      prescriptions: prescriptions.filter((r) => !r.discardedAt).sort(byNewest),
      revisions: revisions.sort((a, b) => a.prescriptionId.localeCompare(b.prescriptionId) || a.revision - b.revision),
    };
  }

  // ------------------------------------------------------------ patients
  readonly patients = {
    list: () => this.backend.listPatients().then((l) => l.sort(byNewest)),
    get: (id: string) => this.backend.transaction((tx) => tx.getPatient(id)),
    /** Create or update. createdAt is kept from the stored record; seeded flag is server-owned. */
    upsert: (input: PatientInput): Promise<Patient> =>
      this.backend.transaction(async (tx) => {
        const now = this.clock();
        const existing = await tx.getPatient(input.id);
        const patient: Patient = {
          ...existing,
          ...input,
          communicationConsent: input.communicationConsent ?? existing?.communicationConsent ?? false,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
          ...(existing?.seeded && { seeded: true }),
        };
        tx.putPatient(patient);
        return patient;
      }),
  };

  // ------------------------------------------------------------ prescriptions (drafts + approved revisions)
  readonly prescriptions = {
    list: () => this.backend.listPrescriptions(),
    get: (id: string) => this.backend.transaction((tx) => tx.getPrescription(id)),
    revisions: (id: string) => this.backend.transaction((tx) => tx.getRevisions(id)).then((l) => l.sort((a, b) => a.revision - b.revision)),

    createDraft: (input: PrescriptionCreate): Promise<Result<{ rx: Prescription; created: boolean }>> =>
      this.backend.transaction(async (tx) => {
        const [existing, patient] = await Promise.all([tx.getPrescription(input.id), tx.getPatient(input.patientId)]);
        if (!patient) return notFound("Patient");
        if (existing) {
          // Idempotent create: same id + same patient returns the stored record; anything else is a conflict.
          if (existing.patientId === input.patientId) return { ok: true, rx: existing, created: false };
          return { ok: false, status: 409, code: "id_conflict", message: "A prescription with this id already exists." } as Rejection;
        }
        const now = this.clock();
        const rx: Prescription = {
          ...input, createdAt: now, updatedAt: now, status: "draft", revision: 0,
          acknowledged: [], changes: [], confirmation: null, followUp: { status: "none", at: null },
        };
        tx.putPrescription(rx);
        return { ok: true, rx, created: true };
      }),

    patchDraft: (id: string, patch: DraftPatch) => this.change(id, (rx, revs, events, now) => planDraftPatch(rx, revs, events, patch, now)),
    reopen: (id: string) => this.change(id, (rx, revs, events, now) => planReopen(rx, revs, events, now)),

    confirm: (id: string, req: ConfirmRequest): Promise<ConfirmPlan | Rejection> =>
      this.backend.transaction(async (tx) => {
        const [rx, revisions, events] = await Promise.all([tx.getPrescription(id), tx.getRevisions(id), tx.getDoseEvents(id)]);
        const plan = planConfirm(rx?.discardedAt ? null : rx, revisions, events, req, this.clock());
        if (plan.ok) {
          if (plan.writes.rx) tx.putPrescription(plan.writes.rx);
          plan.writes.revisions.forEach((r) => tx.putRevision(r));
          plan.writes.doseEvents.forEach((e) => tx.putDoseEvent(e));
        }
        return plan;
      }),

    attachPatientAudio: (id: string, input: AudioRefInput): Promise<Result<{ revision: PrescriptionRevision }>> =>
      this.backend.transaction(async (tx) => {
        const [rx, revisions] = await Promise.all([tx.getPrescription(id), tx.getRevisions(id)]);
        const plan = planAudioRef(rx, revisions, input, this.clock());
        if (plan.ok) tx.putRevision(plan.revision);
        return plan;
      }),

    /** Records the (simulated) follow-up answer. "attention" opens one alert; "resolved" closes open ones. */
    setFollowUp: (id: string, status: Prescription["followUp"]["status"]): Promise<Result<{ rx: Prescription }>> =>
      this.backend.transaction(async (tx) => {
        const [rx, open] = await Promise.all([tx.getPrescription(id), tx.getOpenAlerts(id)]);
        if (!rx) return notFound();
        const now = this.clock();
        const next: Prescription = { ...rx, followUp: { status, at: now }, updatedAt: now };
        tx.putPrescription(next);
        if (status === "attention" && !open.length)
          tx.putAlert({ id: newId("al"), patientId: rx.patientId, prescriptionId: rx.id, reason: "patient_reported_attention", status: "open", createdAt: now, resolvedAt: null, synthetic: true });
        if (status === "resolved") open.forEach((a) => tx.putAlert({ ...a, status: "resolved", resolvedAt: now }));
        return { ok: true, rx: next };
      }),

    /** Soft delete: the record leaves every list, but approved revisions are retained for the audit trail. */
    discard: (id: string): Promise<Result<object>> =>
      this.backend.transaction(async (tx) => {
        const rx = await tx.getPrescription(id);
        if (!rx) return notFound();
        const now = this.clock();
        tx.putPrescription({ ...rx, discardedAt: now, updatedAt: now });
        return { ok: true };
      }),
  };

  // ------------------------------------------------------------ patient responses & follow-up alerts
  readonly responses = {
    record: (input: PatientResponseInput): Promise<Result<{ response: PatientResponse; alert: FollowUpAlert | null }>> =>
      this.backend.transaction(async (tx) => {
        const [patient, open] = await Promise.all([tx.getPatient(input.patientId), input.prescriptionId ? tx.getOpenAlerts(input.prescriptionId) : Promise.resolve([])]);
        if (!patient) return notFound("Patient");
        const now = this.clock();
        const response: PatientResponse = { id: newId("pr"), ...input, respondedAt: now, synthetic: true };
        tx.putResponse(response);
        let alert: FollowUpAlert | null = null;
        if (input.response === "need_help" && input.prescriptionId && !open.length) {
          alert = { id: newId("al"), patientId: input.patientId, prescriptionId: input.prescriptionId, reason: "need_help", status: "open", createdAt: now, resolvedAt: null, synthetic: true };
          tx.putAlert(alert);
        }
        return { ok: true, response, alert };
      }),
    listForPatient: (patientId: string) => this.backend.listResponses(patientId),
  };

  readonly alerts = {
    open: (input: { patientId: string; prescriptionId: string; reason: FollowUpAlertReason }): Promise<FollowUpAlert> =>
      this.backend.transaction(async (tx) => {
        const a: FollowUpAlert = { id: newId("al"), ...input, status: "open", createdAt: this.clock(), resolvedAt: null, synthetic: true };
        tx.putAlert(a);
        return a;
      }),
    list: (status?: FollowUpAlert["status"]) => this.backend.listAlerts(status),
    resolve: (prescriptionId: string): Promise<number> =>
      this.backend.transaction(async (tx) => {
        const open = await tx.getOpenAlerts(prescriptionId);
        const now = this.clock();
        open.forEach((a) => tx.putAlert({ ...a, status: "resolved", resolvedAt: now }));
        return open.length;
      }),
  };

  private change(id: string, plan: (rx: Prescription | null, revs: PrescriptionRevision[], events: DoseEvent[], now: string) => ReturnType<typeof planReopen>) {
    return this.backend.transaction(async (tx) => {
      const [rx, revisions, events] = await Promise.all([tx.getPrescription(id), tx.getRevisions(id), tx.getDoseEvents(id)]);
      if (rx?.discardedAt) return notFound();
      const p = plan(rx, revisions, events, this.clock());
      if (p.ok) {
        tx.putPrescription(p.writes.rx);
        p.writes.revisions.forEach((r) => tx.putRevision(r));
        p.writes.doseEvents.forEach((e) => tx.putDoseEvent(e));
      }
      return p;
    });
  }
}
