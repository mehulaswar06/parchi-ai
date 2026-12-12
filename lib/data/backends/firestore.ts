import "server-only";
import { Firestore, type DocumentReference, type Transaction } from "@google-cloud/firestore";
import type { Patient, Prescription } from "../../types";
import type { ChannelEvent, DoseEvent, FollowUpAlert, PatientResponse, PrescriptionRevision } from "../models";
import type { StorageBackend, Tx } from "../repository";
import type { MedicationSchedule } from "../../schedule/engine";
import type { DispatchAttempt } from "../../schedule/dispatch";

/**
 * Firestore (Native mode) backend — server-side only.
 * Auth is Application Default Credentials: the Cloud Run service account in production, `gcloud auth
 * application-default login` locally. No service-account JSON is read or embedded.
 *
 * Layout (one isolated namespace per environment):
 *   parchiEnvironments/{env}                       { synthetic: true, seededAt }
 *     patients/{patientId}
 *     prescriptions/{prescriptionId}               working draft + confirmation pointer
 *     prescriptionRevisions/{rxId}_r{n}            immutable approved snapshots
 *     doseEvents/{id}  patientResponses/{id}  followUpAlerts/{id}
 */

const ROOT = "parchiEnvironments";
let client: Firestore | null = null;

export function firestoreClient(projectId: string, databaseId: string): Firestore {
  client ??= new Firestore({ projectId, databaseId, ignoreUndefinedProperties: true });
  return client;
}

type Col = "patients" | "prescriptions" | "prescriptionRevisions" | "doseEvents" | "patientResponses" | "followUpAlerts" | "medicationSchedules" | "dispatchAttempts" | "channelEvents";

export class FirestoreBackend implements StorageBackend {
  readonly mode = "firestore" as const;
  private root: DocumentReference;

  constructor(private db: Firestore, readonly environment: string) {
    this.root = db.collection(ROOT).doc(environment);
  }

  private col(name: Col) { return this.root.collection(name); }

  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.runTransaction(async (t: Transaction) => {
      const one = async <V>(c: Col, id: string) => { const s = await t.get(this.col(c).doc(id)); return s.exists ? (s.data() as V) : null; };
      const many = async <V>(q: FirebaseFirestore.Query) => (await t.get(q)).docs.map((d) => d.data() as V);
      const put = (c: Col, id: string, v: object) => { t.set(this.col(c).doc(id), v); };
      const tx: Tx = {
        getPatient: (id) => one<Patient>("patients", id),
        getPrescription: (id) => one<Prescription>("prescriptions", id),
        getRevisions: (id) => many<PrescriptionRevision>(this.col("prescriptionRevisions").where("prescriptionId", "==", id)),
        getDoseEvents: (id) => many<DoseEvent>(this.col("doseEvents").where("prescriptionId", "==", id)),
        getOpenAlerts: (id) => many<FollowUpAlert>(this.col("followUpAlerts").where("prescriptionId", "==", id).where("status", "==", "open")),
        getSchedules: (id) => many<MedicationSchedule>(this.col("medicationSchedules").where("prescriptionId", "==", id)),
        getSchedule: (id) => one<MedicationSchedule>("medicationSchedules", id),
        getDoseEvent: (id) => one<DoseEvent>("doseEvents", id),
        getDispatchAttempt: (id) => one<DispatchAttempt>("dispatchAttempts", id),
        putSchedule: (x) => put("medicationSchedules", x.id, x),
        putDispatchAttempt: (a) => put("dispatchAttempts", a.id, a),
        getChannelEvent: (id) => one<ChannelEvent>("channelEvents", id),
        putChannelEvent: (e) => put("channelEvents", e.id, e),
        putPatient: (p) => put("patients", p.id, p),
        putPrescription: (rx) => put("prescriptions", rx.id, rx),
        putRevision: (r) => put("prescriptionRevisions", r.id, r),
        putDoseEvent: (e) => put("doseEvents", e.id, e),
        putAlert: (a) => put("followUpAlerts", a.id, a),
        putResponse: (r) => put("patientResponses", r.id, r),
      };
      return fn(tx);
    });
  }

  private async all<V>(q: FirebaseFirestore.Query): Promise<V[]> {
    return (await q.get()).docs.map((d) => d.data() as V);
  }

  listPatients() { return this.all<Patient>(this.col("patients")); }
  listPrescriptions() { return this.all<Prescription>(this.col("prescriptions")); }
  listRevisions() { return this.all<PrescriptionRevision>(this.col("prescriptionRevisions")); }
  listResponses(patientId: string) { return this.all<PatientResponse>(this.col("patientResponses").where("patientId", "==", patientId)); }
  listAlerts(status?: FollowUpAlert["status"]) {
    const c = this.col("followUpAlerts");
    return this.all<FollowUpAlert>(status ? c.where("status", "==", status) : c);
  }

  listSchedules() { return this.all<MedicationSchedule>(this.col("medicationSchedules")); }
  listDoseEvents() { return this.all<DoseEvent>(this.col("doseEvents")); }
  /** Single-field range on scheduledAt (no composite index needed); status is filtered by the caller. */
  listEventsBetween(from: string, to: string) { return this.all<DoseEvent>(this.col("doseEvents").where("scheduledAt", ">=", from).where("scheduledAt", "<=", to)); }
  listDispatchAttempts() { return this.all<DispatchAttempt>(this.col("dispatchAttempts")); }
  listChannelEvents() { return this.all<ChannelEvent>(this.col("channelEvents")); }
  async isSeeded() { const s = await this.root.get(); return s.exists && !!s.get("seededAt"); }
  async markSeeded(at: string) { await this.root.set({ synthetic: true, seededAt: at, environment: this.environment }, { merge: true }); }
  async clear() { await this.db.recursiveDelete(this.root); }
}
