import { parseTranscript } from "../parser";
import type { Patient, Prescription } from "../types";
import { DEMO_DOCTOR } from "../types";
import { fingerprint } from "../validate";
import { buildRevision, type PrescriptionRevision } from "./models";
import { proposeSchedule, type MedicationSchedule } from "../schedule/engine";

/** Synthetic demo dataset shared by the browser-local store and the cloud demo environment. */
export function seedData(nowMs = Date.now()): { patients: Patient[]; prescriptions: Prescription[]; revisions: PrescriptionRevision[]; schedules: MedicationSchedule[] } {
  const hoursAgo = (h: number) => new Date(nowMs - h * 3600_000).toISOString();
  const patients: Patient[] = [
    { id: "p-sunita", name: "Sunita Devi (Synthetic)", age: 42, sex: "F", language: "hi", phone: "+91 90000 00001", consent: true, communicationConsent: true, seeded: true, createdAt: hoursAgo(30), updatedAt: hoursAgo(30) },
    { id: "p-ramesh", name: "Ramesh Patil (Synthetic)", age: 58, sex: "M", language: "mr", phone: "+91 90000 00002", consent: true, communicationConsent: true, seeded: true, createdAt: hoursAgo(28), updatedAt: hoursAgo(28) },
    { id: "p-asha", name: "Asha Kumari (Synthetic)", age: 27, sex: "F", language: "hi", phone: "", consent: false, communicationConsent: false, seeded: true, createdAt: hoursAgo(2), updatedAt: hoursAgo(2) },
  ];
  // One confirmed and one pending seeded record so the dashboard isn't empty. Both are clearly marked synthetic.
  const confirmedText = "Khansi aur sardi do din se. Cetirizine 10 mg ek goli raat ko khane ke baad, paanch din. Bhaap lena. Teen din baad dikhana.";
  const c = parseTranscript(confirmedText);
  const fp = fingerprint(c.draft);
  const confirmed: Prescription = {
    id: "rx-seed-1", patientId: "p-ramesh", createdAt: hoursAgo(3), updatedAt: hoursAgo(3), status: "confirmed", source: "typed", parser: "deterministic",
    transcriptRaw: confirmedText, transcriptEdited: confirmedText, draft: c.draft, unplaced: [], parserNotes: c.notes, acknowledged: [], changes: [],
    confirmation: { doctorName: DEMO_DOCTOR.name, doctorLabel: DEMO_DOCTOR.label, at: hoursAgo(3), fingerprint: fp, revision: 1 },
    followUp: { status: "none", at: null }, revision: 1, seeded: true,
  };
  const pendingText = "Pet dard aur ulti. Pantoprazole 40 khali pet, roz ek baar. Halka khana khayein.";
  const p = parseTranscript(pendingText);
  const pending: Prescription = {
    id: "rx-seed-2", patientId: "p-sunita", createdAt: hoursAgo(1), updatedAt: hoursAgo(1), status: "draft", source: "typed", parser: "deterministic",
    transcriptRaw: pendingText, transcriptEdited: pendingText, draft: p.draft, unplaced: p.unplaced, parserNotes: p.notes, acknowledged: [], changes: [],
    confirmation: null, followUp: { status: "none", at: null }, revision: 0, seeded: true,
  };
  const revision = buildRevision(confirmed, { revision: 1, fingerprint: fp, confirmedAt: hoursAgo(3), doctorName: DEMO_DOCTOR.name, doctorLabel: DEMO_DOCTOR.label, idempotencyKey: null });
  // The confirmed seed gets PENDING reminder proposals (no events until a doctor accepts them).
  const schedules = revision.medicines.map((m) => proposeSchedule(revision, m, new Date(nowMs).toISOString()));
  return { patients, prescriptions: [pending, confirmed], revisions: [revision], schedules };
}
