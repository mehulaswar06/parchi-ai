import "server-only";
import { Pool, type PoolClient } from "@neondatabase/serverless";
import type { Patient, Prescription } from "../../types";
import type { ChannelEvent, DoseEvent, FollowUpAlert, PatientResponse, PrescriptionRevision } from "../models";
import type { StorageBackend, Tx } from "../repository";
import type { MedicationSchedule } from "../../schedule/engine";
import type { DispatchAttempt } from "../../schedule/dispatch";
import type { CourseFollowUp } from "../../schedule/followUp";
import { dbUrl } from "../../db/client";

/**
 * Postgres backend (Neon) — server-side only.
 *
 * Layout: one generic document table, one isolated namespace per environment (`env`), mirroring the former
 * collection layout (patients, prescriptions, prescriptionRevisions, doseEvents, patientResponses, followUpAlerts,
 * medicationSchedules, dispatchAttempts, channelEvents). The full record lives in `data` (jsonb); a few fields are
 * lifted into indexed columns for the queries the repositories need.
 *
 * Transactions use the Neon websocket Pool (real BEGIN/COMMIT). Every transaction first takes a per-environment
 * advisory lock, so read-modify-write sequences (approvals, idempotent webhook processing) are serialised and
 * never interleave. As with the other backends, writes are buffered and flushed after all reads.
 */

export const PARCHI_DOCS_SCHEMA = `
CREATE TABLE IF NOT EXISTS parchi_env (
  env text PRIMARY KEY,
  synthetic boolean NOT NULL DEFAULT true,
  seeded_at timestamptz
);
CREATE TABLE IF NOT EXISTS parchi_docs (
  env text NOT NULL,
  col text NOT NULL,
  id text NOT NULL,
  data jsonb NOT NULL,
  prescription_id text,
  patient_id text,
  status text,
  scheduled_at text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (env, col, id)
);
CREATE INDEX IF NOT EXISTS parchi_docs_rx_idx ON parchi_docs (env, col, prescription_id);
CREATE INDEX IF NOT EXISTS parchi_docs_patient_idx ON parchi_docs (env, col, patient_id);
CREATE INDEX IF NOT EXISTS parchi_docs_sched_idx ON parchi_docs (env, col, scheduled_at);
CREATE INDEX IF NOT EXISTS parchi_docs_status_idx ON parchi_docs (env, col, status);
`;

let pool: Pool | null = null;
export function parchiPool(): Pool {
  const url = dbUrl();
  if (!url) throw new Error("POSTGRES_DB_URL is not set");
  pool ??= new Pool({ connectionString: url, max: 4 });
  return pool;
}

let schemaReady: Promise<void> | null = null;
/** Idempotent: creates the tables on first use in this process. */
function ensureSchema(p: Pool): Promise<void> {
  schemaReady ??= (async () => {
    const c = await p.connect();
    try {
      await c.query("SELECT pg_advisory_lock(7263001)");
      try { await c.query(PARCHI_DOCS_SCHEMA); } finally { await c.query("SELECT pg_advisory_unlock(7263001)"); }
    } finally { c.release(); }
  })().catch((e) => { schemaReady = null; throw e; });
  return schemaReady;
}

type Col = "patients" | "prescriptions" | "prescriptionRevisions" | "doseEvents" | "patientResponses" | "followUpAlerts" | "medicationSchedules" | "dispatchAttempts" | "channelEvents" | "courseFollowUps";
interface Q { query<R = unknown>(text: string, values?: unknown[]): Promise<{ rows: R[] }> }

const str = (v: unknown) => (typeof v === "string" ? v : null);
const lift = (v: object) => {
  const r = v as Record<string, unknown>;
  return { prescriptionId: str(r.prescriptionId), patientId: str(r.patientId), status: str(r.status), scheduledAt: str(r.scheduledAt) };
};

export class PostgresBackend implements StorageBackend {
  readonly mode = "postgres" as const;
  constructor(private pool: Pool, readonly environment: string) {}

  private async ready() { await ensureSchema(this.pool); }

  private async one<V>(q: Q, col: Col, id: string): Promise<V | null> {
    const r = await q.query<{ data: V }>("SELECT data FROM parchi_docs WHERE env=$1 AND col=$2 AND id=$3", [this.environment, col, id]);
    return r.rows[0]?.data ?? null;
  }
  private async many<V>(q: Q, col: Col, where = "", values: unknown[] = []): Promise<V[]> {
    const r = await q.query<{ data: V }>(`SELECT data FROM parchi_docs WHERE env=$1 AND col=$2 ${where}`, [this.environment, col, ...values]);
    return r.rows.map((x) => x.data);
  }
  private async put(q: Q, col: Col, id: string, v: object) {
    const l = lift(v);
    await q.query(
      `INSERT INTO parchi_docs (env, col, id, data, prescription_id, patient_id, status, scheduled_at)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8)
       ON CONFLICT (env, col, id) DO UPDATE SET data=EXCLUDED.data, prescription_id=EXCLUDED.prescription_id,
         patient_id=EXCLUDED.patient_id, status=EXCLUDED.status, scheduled_at=EXCLUDED.scheduled_at, updated_at=now()`,
      [this.environment, col, id, JSON.stringify(v), l.prescriptionId, l.patientId, l.status, l.scheduledAt],
    );
  }

  async transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    await this.ready();
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`parchi:${this.environment}`]);
      const writes: Array<() => Promise<void>> = [];
      const w = (col: Col, id: string, v: object) => { writes.push(() => this.put(client, col, id, v)); };
      const tx: Tx = {
        getPatient: (id) => this.one<Patient>(client, "patients", id),
        getPrescription: (id) => this.one<Prescription>(client, "prescriptions", id),
        getRevisions: (id) => this.many<PrescriptionRevision>(client, "prescriptionRevisions", "AND prescription_id=$3", [id]),
        getDoseEvents: (id) => this.many<DoseEvent>(client, "doseEvents", "AND prescription_id=$3", [id]),
        getOpenAlerts: (id) => this.many<FollowUpAlert>(client, "followUpAlerts", "AND prescription_id=$3 AND status='open'", [id]),
        getSchedules: (id) => this.many<MedicationSchedule>(client, "medicationSchedules", "AND prescription_id=$3", [id]),
        getSchedule: (id) => this.one<MedicationSchedule>(client, "medicationSchedules", id),
        getDoseEvent: (id) => this.one<DoseEvent>(client, "doseEvents", id),
        getDispatchAttempt: (id) => this.one<DispatchAttempt>(client, "dispatchAttempts", id),
        putSchedule: (x) => w("medicationSchedules", x.id, x),
        putDispatchAttempt: (a) => w("dispatchAttempts", a.id, a),
        getChannelEvent: (id) => this.one<ChannelEvent>(client, "channelEvents", id),
        getCourseFollowUp: (id) => this.one<CourseFollowUp>(client, "courseFollowUps", id),
        putCourseFollowUp: (f) => w("courseFollowUps", f.id, f),
        putChannelEvent: (e) => w("channelEvents", e.id, e),
        putPatient: (p) => w("patients", p.id, p),
        putPrescription: (rx) => w("prescriptions", rx.id, rx),
        putRevision: (r) => w("prescriptionRevisions", r.id, r),
        putDoseEvent: (e) => w("doseEvents", e.id, e),
        putAlert: (a) => w("followUpAlerts", a.id, a),
        putResponse: (r) => w("patientResponses", r.id, r),
      };
      const out = await fn(tx);
      for (const run of writes) await run();
      await client.query("COMMIT");
      return out;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  private async list<V>(col: Col, where = "", values: unknown[] = []): Promise<V[]> {
    await this.ready();
    return this.many<V>(this.pool, col, where, values);
  }

  listPatients() { return this.list<Patient>("patients"); }
  listPrescriptions() { return this.list<Prescription>("prescriptions"); }
  listRevisions() { return this.list<PrescriptionRevision>("prescriptionRevisions"); }
  listResponses(patientId: string) { return this.list<PatientResponse>("patientResponses", "AND patient_id=$3", [patientId]); }
  listAlerts(status?: FollowUpAlert["status"]) { return status ? this.list<FollowUpAlert>("followUpAlerts", "AND status=$3", [status]) : this.list<FollowUpAlert>("followUpAlerts"); }
  listSchedules() { return this.list<MedicationSchedule>("medicationSchedules"); }
  listDoseEvents() { return this.list<DoseEvent>("doseEvents"); }
  /** ISO-8601 UTC strings compare lexicographically, matching the in-memory backend. */
  listEventsBetween(from: string, to: string) { return this.list<DoseEvent>("doseEvents", "AND scheduled_at >= $3 AND scheduled_at <= $4", [from, to]); }
  listDispatchAttempts() { return this.list<DispatchAttempt>("dispatchAttempts"); }
  listCourseFollowUps() { return this.list<CourseFollowUp>("courseFollowUps"); }
  listChannelEvents() { return this.list<ChannelEvent>("channelEvents"); }

  async isSeeded() {
    await this.ready();
    const r = await this.pool.query<{ seeded_at: string | null }>("SELECT seeded_at FROM parchi_env WHERE env=$1", [this.environment]);
    return !!r.rows[0]?.seeded_at;
  }
  async markSeeded(at: string) {
    await this.ready();
    await this.pool.query(
      "INSERT INTO parchi_env (env, synthetic, seeded_at) VALUES ($1, true, $2) ON CONFLICT (env) DO UPDATE SET seeded_at=EXCLUDED.seeded_at",
      [this.environment, at],
    );
  }
  async clear() {
    await this.ready();
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`parchi:${this.environment}`]);
      await c.query("DELETE FROM parchi_docs WHERE env=$1", [this.environment]);
      await c.query("DELETE FROM parchi_env WHERE env=$1", [this.environment]);
      await c.query("COMMIT");
    } catch (e) { await c.query("ROLLBACK").catch(() => undefined); throw e; } finally { c.release(); }
  }
}
