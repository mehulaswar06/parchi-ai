import type { Patient, Prescription } from "../../types";
import type { ChannelEvent, DoseEvent, FollowUpAlert, PatientResponse, PrescriptionRevision } from "../models";
import type { StorageBackend, Tx } from "../repository";
import type { MedicationSchedule } from "../../schedule/engine";
import type { DispatchAttempt } from "../../schedule/dispatch";
import type { CourseFollowUp } from "../../schedule/followUp";

/**
 * In-memory backend with the same transactional semantics as Postgres (serialised, all-or-nothing).
 * Used by the contract tests. Not persistent; never used to claim persistence in the app.
 */
export class MemoryBackend implements StorageBackend {
  readonly mode = "memory" as const;
  private patients = new Map<string, Patient>();
  private prescriptions = new Map<string, Prescription>();
  private revisions = new Map<string, PrescriptionRevision>();
  private doseEvents = new Map<string, DoseEvent>();
  private alerts = new Map<string, FollowUpAlert>();
  private responses = new Map<string, PatientResponse>();
  private schedules = new Map<string, MedicationSchedule>();
  private attempts = new Map<string, DispatchAttempt>();
  private channelEvents = new Map<string, ChannelEvent>();
  private followUps = new Map<string, CourseFollowUp>();
  private seededAt: string | null = null;
  private lock: Promise<unknown> = Promise.resolve();

  constructor(readonly environment = "memory-test") {}

  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    const run = this.lock.then(async () => {
      const writes: (() => void)[] = [];
      const c = <V>(v: V | undefined): V | null => (v === undefined ? null : structuredClone(v));
      const tx: Tx = {
        getPatient: async (id) => c(this.patients.get(id)),
        getPrescription: async (id) => c(this.prescriptions.get(id)),
        getRevisions: async (id) => [...this.revisions.values()].filter((r) => r.prescriptionId === id).map((r) => structuredClone(r)),
        getDoseEvents: async (id) => [...this.doseEvents.values()].filter((e) => e.prescriptionId === id).map((e) => structuredClone(e)),
        getOpenAlerts: async (id) => [...this.alerts.values()].filter((a) => a.prescriptionId === id && a.status === "open").map((a) => structuredClone(a)),
        getSchedules: async (id) => [...this.schedules.values()].filter((s) => s.prescriptionId === id).map((s) => structuredClone(s)),
        getSchedule: async (id) => c(this.schedules.get(id)),
        getDoseEvent: async (id) => c(this.doseEvents.get(id)),
        getDispatchAttempt: async (id) => c(this.attempts.get(id)),
        putSchedule: (s) => writes.push(() => this.schedules.set(s.id, structuredClone(s))),
        putDispatchAttempt: (a) => writes.push(() => this.attempts.set(a.id, structuredClone(a))),
        getChannelEvent: async (id) => c(this.channelEvents.get(id)),
        getCourseFollowUp: async (id) => c(this.followUps.get(id)),
        putCourseFollowUp: (f) => writes.push(() => this.followUps.set(f.id, structuredClone(f))),
        putChannelEvent: (e) => writes.push(() => this.channelEvents.set(e.id, structuredClone(e))),
        putPatient: (p) => writes.push(() => this.patients.set(p.id, structuredClone(p))),
        putPrescription: (rx) => writes.push(() => this.prescriptions.set(rx.id, structuredClone(rx))),
        putRevision: (r) => writes.push(() => this.revisions.set(r.id, structuredClone(r))),
        putDoseEvent: (e) => writes.push(() => this.doseEvents.set(e.id, structuredClone(e))),
        putAlert: (a) => writes.push(() => this.alerts.set(a.id, structuredClone(a))),
        putResponse: (r) => writes.push(() => this.responses.set(r.id, structuredClone(r))),
      };
      const out = await fn(tx);
      writes.forEach((w) => w());
      return out;
    });
    this.lock = run.catch(() => undefined);
    return run;
  }

  async listPatients() { return [...this.patients.values()].map((p) => structuredClone(p)); }
  async listPrescriptions() { return [...this.prescriptions.values()].map((p) => structuredClone(p)); }
  async listRevisions() { return [...this.revisions.values()].map((r) => structuredClone(r)); }
  async listResponses(patientId: string) { return [...this.responses.values()].filter((r) => r.patientId === patientId).map((r) => structuredClone(r)); }
  async listAlerts(status?: FollowUpAlert["status"]) { return [...this.alerts.values()].filter((a) => !status || a.status === status).map((a) => structuredClone(a)); }
  async listSchedules() { return [...this.schedules.values()].map((s) => structuredClone(s)); }
  async listDoseEvents() { return [...this.doseEvents.values()].map((e) => structuredClone(e)); }
  async listEventsBetween(from: string, to: string) { return [...this.doseEvents.values()].filter((e) => e.scheduledAt >= from && e.scheduledAt <= to).map((e) => structuredClone(e)); }
  async listDispatchAttempts() { return [...this.attempts.values()].map((a) => structuredClone(a)); }
  async listCourseFollowUps() { return [...this.followUps.values()].map((f) => structuredClone(f)); }
  async listChannelEvents() { return [...this.channelEvents.values()].map((e) => structuredClone(e)); }
  /** Test helper: responses are otherwise only listed per patient. */
  async listAllResponses() { return [...this.responses.values()].map((r) => structuredClone(r)); }
  async isSeeded() { return this.seededAt !== null; }
  async markSeeded(at: string) { this.seededAt = at; }
  async clear() {
    for (const m of [this.patients, this.prescriptions, this.revisions, this.doseEvents, this.alerts, this.responses, this.schedules, this.attempts, this.channelEvents, this.followUps] as Map<string, unknown>[]) m.clear();
    this.seededAt = null;
  }
}
