import "server-only";
import { desc, eq, inArray, or } from "drizzle-orm";
import { shapeAccess, shapeAssistance, shapeCalls, shapeDoses, summarizeAdherence, summarizeAdherenceByPrescription, type ActivityResponse, type RawDose } from "../activity";
import type { RevisionSnapshot } from "../confirm";
import { getDb } from "./client";
import { accessEvents, assistanceRequests, callEvents, calls, doseEvents, patients, prescriptions, revisions } from "./schema";

const CAP = { calls: 30, events: 600, access: 300, assistance: 50, doses: 400 };

/** Everything the doctor activity page shows for ONE patient. Selects only needed columns: never phone numbers, code hashes, caller hashes or call SIDs. */
export async function getPatientActivity(patientId: string, now = new Date()): Promise<ActivityResponse> {
  const db = getDb();
  const empty = (known: boolean): ActivityResponse => ({ patientKnown: known, calls: [], access: [], assistance: [], doses: [], adherence: summarizeAdherence([], now), adherenceByPrescription: [], generatedAt: now.toISOString() });
  const [pt] = await db.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId)).limit(1);
  if (!pt) return empty(false);
  const rxs = await db.select({ id: prescriptions.id, currentRevisionId: prescriptions.currentRevisionId, createdAt: prescriptions.createdAt }).from(prescriptions).where(eq(prescriptions.patientId, patientId));
  const rxIds = rxs.map((r) => r.id);
  const current = new Set(rxs.map((r) => r.currentRevisionId).filter((x): x is string => !!x));

  const assistanceRows = await db.select({ id: assistanceRequests.id, channel: assistanceRequests.channel, message: assistanceRequests.message, status: assistanceRequests.status, createdAt: assistanceRequests.createdAt, resolvedAt: assistanceRequests.resolvedAt, urgent: assistanceRequests.urgent })
    .from(assistanceRequests).where(rxIds.length ? or(eq(assistanceRequests.patientId, patientId), inArray(assistanceRequests.prescriptionId, rxIds)) : eq(assistanceRequests.patientId, patientId)).orderBy(desc(assistanceRequests.createdAt)).limit(CAP.assistance);
  if (rxIds.length === 0) return { ...empty(true), assistance: shapeAssistance(assistanceRows) };

  const [callRows, revRows, doseRows] = await Promise.all([
    db.select({ key: calls.key, stage: calls.stage, twilioStatus: calls.twilioStatus, createdAt: calls.createdAt }).from(calls).where(inArray(calls.prescriptionId, rxIds)).orderBy(desc(calls.createdAt)).limit(CAP.calls),
    db.select({ id: revisions.id, snapshot: revisions.snapshot }).from(revisions).where(inArray(revisions.prescriptionId, rxIds)),
    db.select({ id: doseEvents.id, prescriptionId: doseEvents.prescriptionId, medicineId: doseEvents.medicineId, scheduledAt: doseEvents.scheduledAt, status: doseEvents.status, recordedAt: doseEvents.recordedAt }).from(doseEvents).where(inArray(doseEvents.prescriptionId, rxIds)).orderBy(desc(doseEvents.scheduledAt)).limit(CAP.doses),
  ]);
  const callKeys = callRows.map((c) => c.key);
  const revIds = revRows.map((r) => r.id);
  const [evRows, accessRows] = await Promise.all([
    callKeys.length ? db.select({ callKey: callEvents.callKey, type: callEvents.type, createdAt: callEvents.createdAt, payload: callEvents.payload }).from(callEvents).where(inArray(callEvents.callKey, callKeys)).limit(CAP.events) : Promise.resolve([]),
    revIds.length ? db.select({ callSid: accessEvents.callSid, type: accessEvents.type, createdAt: accessEvents.createdAt }).from(accessEvents).where(inArray(accessEvents.revisionId, revIds)).orderBy(desc(accessEvents.createdAt)).limit(CAP.access) : Promise.resolve([]),
  ]);

  // The "started" payload tells reminder calls from follow-up calls; only kind + doseEventId leave this function (through shapeCalls).
  const startedByKey = new Map<string, { kind?: string; doseEventId?: string }>();
  for (const e of evRows) if (e.type === "started") startedByKey.set(e.callKey, (e.payload as { kind?: string; doseEventId?: string } | null) ?? {});

  const medByRev = new Map<string, RevisionSnapshot["draft"]["medicines"]>();
  for (const r of revRows) medByRev.set(r.id, (r.snapshot as RevisionSnapshot | null)?.draft?.medicines ?? []);
  const doses: RawDose[] = doseRows.map((d) => {
    const revId = d.id.split(":")[0] ?? "";
    const med = medByRev.get(revId)?.find((m) => m.id === d.medicineId);
    return { id: d.id, medicineId: d.medicineId, scheduledAt: d.scheduledAt, status: d.status, recordedAt: d.recordedAt, prescriptionId: d.prescriptionId, medicineName: med?.name ?? null, dose: med?.dose ?? null, current: current.has(revId) };
  });
  const doseViews = shapeDoses(doses);
  return {
    patientKnown: true,
    calls: shapeCalls(callRows.map((c) => ({ ...c, started: startedByKey.get(c.key) ?? null })), evRows),
    access: shapeAccess(accessRows),
    assistance: shapeAssistance(assistanceRows),
    doses: doseViews,
    adherence: summarizeAdherence(doseViews, now),
    adherenceByPrescription: summarizeAdherenceByPrescription(doseViews, rxs, now),
    generatedAt: now.toISOString(),
  };
}
