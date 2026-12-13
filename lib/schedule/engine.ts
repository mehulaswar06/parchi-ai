/**
 * Deterministic medication reminder scheduling — pure functions, no I/O.
 *
 * Input is ONLY the doctor-approved revision snapshot. The engine never changes medicine identity, dose,
 * frequency, duration or food timing; it only places reminder times on the calendar.
 *
 *   OD / HS / "subah" / BD / BD(morning & evening) / TDS  -> default communication windows (editable)
 *   slot patterns 1-0-2, 1-1-1, 1-0-0-1                     -> one reminder per NON-ZERO slot, quantity per slot kept
 *   QID                                                     -> no default (times must be entered)
 *   explicit "every N hours"                                -> interval preserved; first-dose anchor required
 *   PRN, tapering/irregular, unknown frequency,
 *   missing dose / duration / unit, dose–form conflicts     -> not schedulable (reason recorded)
 */
import type { PrescriptionMedicine, PrescriptionRevision } from "../data/models";
import { calculateQuantity, fmtFrac, parseDose, parseQuantity, parseSchedule, type Frac } from "../medicines/quantity";
import { FREQUENCIES } from "../vocab";
import { DEFAULT_REMINDER_CONFIG, type ReminderConfig } from "./config";

// ------------------------------------------------------------------ models

export type ScheduleStatus = "pending_acceptance" | "active" | "cancelled" | "superseded" | "completed" | "not_schedulable";
export type TimingSource = "default_windows" | "dictated_periods" | "doctor_adjusted" | "interval_anchor";

export interface ScheduleSlot {
  key: string; // "morning", "evening", "slot1"... stable within the schedule
  label: string; // "Morning", "Evening", "Twice daily — 1st"
  time: string | null; // "HH:MM" local; null = must be entered
  quantity: string; // units per administration in this slot, e.g. "1", "2", "½"
  source: "default" | "doctor_adjusted";
}

export interface MedicationSchedule {
  id: string; // `${prescriptionId}_r${revision}_${medicineId}` — deterministic => idempotent
  patientId: string;
  prescriptionId: string;
  prescriptionRevision: number;
  medicineId: string;
  medicineName: string;
  /** Approved instruction reference: revision document id + medicine line id. */
  instructionRef: string;
  status: ScheduleStatus;
  kind: "daily_slots" | "interval" | "none";
  timeZone: string;
  timingSource: TimingSource;
  slots: ScheduleSlot[];
  interval: { hours: number; firstDoseTime: string | null; quantity: string } | null;
  unitType: string | null;
  durationDays: number | null;
  startDate: string | null; // YYYY-MM-DD local
  endDate: string | null;
  administrations: number | null;
  totalUnits: string | null; // sum over administrations (e.g. "9")
  /** Course total from the approved quantity calculation, for reconciliation. */
  approvedTotal: string | null;
  reconciliation: "matches" | "differs" | "not_applicable";
  foodTiming: string | null; // kept as instruction text — never converted into a clock time
  reason: string | null; // why not schedulable / why times are needed
  needsInput: "times" | "anchor" | null;
  /** Increments whenever accepted times/dates change; part of event ids. */
  version: number;
  acceptedAt: string | null;
  acceptedBy: "doctor" | null;
  cancelledReason: "skipped_by_doctor" | null;
  createdAt: string;
  updatedAt: string;
  synthetic: true;
}

export type DoseEventScheduleStatus = "scheduled" | "cancelled" | "superseded";
/** A planned administration. Schedule status only — patient responses and message delivery are recorded separately. */
export interface ScheduledDoseEvent {
  id: string;
  patientId: string;
  prescriptionId: string;
  prescriptionRevision: number;
  medicineId: string;
  scheduleId: string;
  scheduledAt: string; // UTC ISO
  localDate: string; // YYYY-MM-DD in timeZone
  localTime: string; // HH:MM in timeZone
  timeZone: string;
  unitsPerAdministration: string; // "1", "2", "½"
  unitType: string | null;
  instructionRef: string;
  status: DoseEventScheduleStatus;
  statusReason: string | null;
  createdAt: string;
  updatedAt: string;
  synthetic: true;
}

// ------------------------------------------------------------------ time zone (Intl-based, deterministic)

const pad = (n: number) => String(n).padStart(2, "0");
function offsetMinutes(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(utcMs));
  const v = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second"));
  return Math.round((asUtc - utcMs) / 60000);
}
/** Local wall-clock date+time in `timeZone` -> UTC ISO string. */
export function zonedToUtc(localDate: string, localTime: string, timeZone: string): string {
  const [y, mo, d] = localDate.split("-").map(Number);
  const [h, mi] = localTime.split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off1 = offsetMinutes(guess - 0, timeZone);
  const off2 = offsetMinutes(guess - off1 * 60000, timeZone);
  return new Date(guess - off2 * 60000).toISOString();
}
/** UTC instant -> local { date, time } in `timeZone`. */
export function utcToZoned(iso: string, timeZone: string): { date: string; time: string } {
  const ms = Date.parse(iso);
  const local = new Date(ms + offsetMinutes(ms, timeZone) * 60000);
  return { date: `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`, time: `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}` };
}
export const addDays = (date: string, n: number) => { const [y, m, d] = date.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };
export const isTime = (t: string | null | undefined): t is string => !!t && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
export const isDate = (d: string | null | undefined): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
/** "08:00" -> "8:00 AM" */
export function fmtTime12(t: string): string { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${pad(m)} ${h < 12 ? "AM" : "PM"}`; }

// ------------------------------------------------------------------ proposal

export const scheduleId = (prescriptionId: string, revision: number, medicineId: string) => `${prescriptionId}_r${revision}_${medicineId}`;

const fracSum = (a: Frac[]) => a.reduce((s, f) => ({ n: s.n * f.d + f.n * s.d, d: s.d * f.d }), { n: 0, d: 1 } as Frac);
const reduce = (f: Frac) => { const g = (a: number, b: number): number => (b ? g(b, a % b) : a); const k = g(Math.abs(f.n), f.d) || 1; return { n: f.n / k, d: f.d / k }; };

/** Default slot layout for a standard daily frequency (communication windows, editable). */
function slotsFor(frequencyLabel: string, cfg: ReminderConfig): { slots: Omit<ScheduleSlot, "quantity" | "source">[]; source: TimingSource } | null {
  const w = cfg.windows;
  const code = FREQUENCIES.find((f) => f.label === frequencyLabel)?.code ?? null;
  switch (code) {
    case "OD": return { slots: [{ key: "daily", label: "Once daily", time: w.morning }], source: "default_windows" };
    case "OM": return { slots: [{ key: "morning", label: "Morning", time: w.morning }], source: "dictated_periods" };
    case "HS": return { slots: [{ key: "night", label: "Night", time: w.night }], source: "dictated_periods" };
    case "BD": return { slots: [{ key: "morning", label: "Morning", time: w.morning }, { key: "evening", label: "Evening", time: w.evening }], source: "dictated_periods" };
    case "BD2": return { slots: [{ key: "bd1", label: "Twice daily — 1st", time: cfg.twiceDaily[0] }, { key: "bd2", label: "Twice daily — 2nd", time: cfg.twiceDaily[1] }], source: "default_windows" };
    case "TDS": return { slots: [{ key: "tds1", label: "Three times — 1st", time: cfg.thriceDaily[0] }, { key: "tds2", label: "Three times — 2nd", time: cfg.thriceDaily[1] }, { key: "tds3", label: "Three times — 3rd", time: cfg.thriceDaily[2] }], source: "default_windows" };
    case "QID": return { slots: [1, 2, 3, 4].map((i) => ({ key: `qid${i}`, label: `Four times — ${["1st", "2nd", "3rd", "4th"][i - 1]}`, time: null })), source: "default_windows" };
    default: return null;
  }
}

/** First local date whose first reminder is still in the future at `now`, so a full course fits (editable). */
export function defaultStartDate(firstTime: string | null, now: string, timeZone: string): string {
  const { date, time } = utcToZoned(now, timeZone);
  return firstTime && time < firstTime ? date : addDays(date, 1);
}

/**
 * Build the PENDING schedule for one approved medicine line. Never creates events.
 */
export function proposeSchedule(
  revision: Pick<PrescriptionRevision, "id" | "prescriptionId" | "patientId" | "revision">,
  med: PrescriptionMedicine,
  now: string,
  cfg: ReminderConfig = DEFAULT_REMINDER_CONFIG,
): MedicationSchedule {
  const base: MedicationSchedule = {
    id: scheduleId(revision.prescriptionId, revision.revision, med.id), patientId: revision.patientId, prescriptionId: revision.prescriptionId,
    prescriptionRevision: revision.revision, medicineId: med.id, medicineName: med.verifiedName ?? med.spokenName, instructionRef: `${revision.id}#${med.id}`,
    status: "not_schedulable", kind: "none", timeZone: cfg.timeZone, timingSource: "default_windows", slots: [], interval: null,
    unitType: null, durationDays: med.durationDays, startDate: null, endDate: null, administrations: null, totalUnits: null,
    approvedTotal: med.quantity?.total ?? null, reconciliation: "not_applicable", foodTiming: med.foodTiming, reason: null, needsInput: null,
    version: 0, acceptedAt: null, acceptedBy: null, cancelledReason: null, createdAt: now, updatedAt: now, synthetic: true,
  };
  const no = (reason: string): MedicationSchedule => ({ ...base, reason });
  const sched = parseSchedule(med.frequency);
  if (sched.kind === "prn") return no("As-needed (SOS) medicine — reminders are not scheduled automatically.");
  if (sched.kind === "irregular") return no("Tapering or irregular schedule — reminders are not scheduled automatically.");
  if (sched.kind === "unknown") return no(med.frequency ? `Frequency "${med.frequency}" has no defined daily timing — reminders need clarification.` : "Frequency missing — reminders cannot be scheduled.");
  if (!med.durationDays) return no("Duration missing — reminders cannot be scheduled.");
  const dose = parseDose(med.doseQuantity);
  const q = calculateQuantity({ dose: med.doseQuantity, frequency: med.frequency, duration_days: med.durationDays, dosageForm: med.dosageForm });
  if (q.status === "not_calculated" && q.reason === "conflict") return no(`${q.message} Reminders cannot be scheduled.`);
  const unitType = dose?.unit ?? (med.dosageForm === "tablet" || med.dosageForm === "capsule" ? med.dosageForm : null);

  let slots: ScheduleSlot[];
  let kind: MedicationSchedule["kind"] = "daily_slots";
  let interval: MedicationSchedule["interval"] = null;
  let timingSource: TimingSource;
  if (sched.kind === "slots") {
    if (!unitType) return no("The unit for the dose pattern is not specified — reminders cannot be scheduled.");
    const names3 = [["morning", "Morning", cfg.windows.morning], ["afternoon", "Afternoon", cfg.windows.afternoon], ["evening", "Evening / night", cfg.windows.evening]] as const;
    const names4 = [["morning", "Morning", cfg.windows.morning], ["afternoon", "Afternoon", cfg.windows.afternoon], ["evening", "Evening", cfg.windows.evening], ["night", "Night", cfg.windows.night]] as const;
    const names = sched.slots.length === 4 ? names4 : names3;
    // Zero-dose slots never become reminders.
    slots = sched.slots.flatMap((q, i) => (q.n === 0 ? [] : [{ key: names[i][0], label: names[i][1], time: names[i][2], quantity: fmtFrac(q), source: "default" as const }]));
    timingSource = "dictated_periods";
  } else {
    if (!dose?.qty) return no("Units per dose missing — reminders cannot be scheduled.");
    const qty = fmtFrac(dose.qty);
    if (sched.intervalHours) {
      kind = "interval";
      interval = { hours: sched.intervalHours, firstDoseTime: null, quantity: qty };
      slots = [];
      timingSource = "interval_anchor";
      const s = { ...base, status: "pending_acceptance" as const, kind, interval, slots, timingSource, unitType, reason: `Every ${sched.intervalHours} hours: the ${sched.intervalHours}-hour interval is kept. Enter the first dose time.`, needsInput: "anchor" as const };
      return { ...s, ...summarize(s, [qty], sched.dosesPerDay * med.durationDays) };
    }
    const layout = slotsFor(sched.label, cfg);
    if (!layout) return no(`Frequency "${sched.label}" is not supported for automatic reminders.`);
    slots = layout.slots.map((s) => ({ ...s, quantity: qty, source: "default" as const }));
    timingSource = layout.source;
  }
  const needsTimes = slots.some((s) => !s.time);
  const s: MedicationSchedule = {
    ...base, status: "pending_acceptance", kind, interval, slots, timingSource, unitType,
    reason: needsTimes ? "No default times for this frequency — enter a reminder time for each dose." : null,
    needsInput: needsTimes ? "times" : null,
    startDate: needsTimes ? null : defaultStartDate([...slots].map((x) => x.time!).sort()[0], now, cfg.timeZone),
  };
  return { ...s, ...summarize(s, slots.map((x) => x.quantity), slots.length * med.durationDays) };
}

/** Administrations, unit totals, end date and reconciliation against the approved course total. */
function summarize(s: MedicationSchedule, perDayQuantities: string[], administrations: number): Pick<MedicationSchedule, "administrations" | "totalUnits" | "endDate" | "reconciliation"> {
  const days = s.durationDays ?? 0;
  const qs = perDayQuantities.map((q) => parseQuantity(q)!);
  const perDay = s.kind === "interval" ? reduce({ n: qs[0].n * (24 / s.interval!.hours), d: qs[0].d }) : reduce(fracSum(qs));
  const total = reduce({ n: perDay.n * days, d: perDay.d });
  const totalUnits = fmtFrac(total);
  return {
    administrations,
    totalUnits,
    endDate: s.startDate ? addDays(s.startDate, days - 1) : null,
    reconciliation: s.approvedTotal === null ? "not_applicable" : s.approvedTotal === totalUnits ? "matches" : "differs",
  };
}

// ------------------------------------------------------------------ acceptance & event generation

export interface AcceptInput {
  /** Optional per-slot time overrides (HH:MM local). */
  times?: Record<string, string>;
  startDate?: string;
  /** Interval schedules: first dose time on the start date. */
  firstDoseTime?: string;
}

export type AcceptResult = { ok: true; schedule: MedicationSchedule } | { ok: false; code: string; message: string };

/** Apply the doctor's choices (or the defaults) to a schedule. Pure: returns the schedule to store. */
export function applyAcceptance(s: MedicationSchedule, input: AcceptInput, now: string): AcceptResult {
  if (s.status === "not_schedulable") return { ok: false, code: "not_schedulable", message: s.reason ?? "This medicine cannot be scheduled." };
  if (s.status === "superseded" || s.status === "completed") return { ok: false, code: "not_active", message: `This schedule is ${s.status}.` };
  for (const [k, t] of Object.entries(input.times ?? {})) if (!isTime(t) || !s.slots.some((x) => x.key === k)) return { ok: false, code: "bad_time", message: `Invalid reminder time for ${k}.` };
  if (input.startDate !== undefined && !isDate(input.startDate)) return { ok: false, code: "bad_date", message: "Invalid start date." };
  if (input.firstDoseTime !== undefined && !isTime(input.firstDoseTime)) return { ok: false, code: "bad_time", message: "Invalid first dose time." };

  const slots = s.slots.map((x) => (input.times?.[x.key] && input.times[x.key] !== x.time ? { ...x, time: input.times[x.key], source: "doctor_adjusted" as const } : x));
  if (slots.some((x) => !x.time)) return { ok: false, code: "times_required", message: "Enter a reminder time for every dose of this frequency." };
  const times = slots.map((x) => x.time!);
  if (new Set(times).size !== times.length) return { ok: false, code: "duplicate_times", message: "Two doses cannot share the same reminder time." };
  const interval = s.interval ? { ...s.interval, firstDoseTime: input.firstDoseTime ?? s.interval.firstDoseTime } : null;
  if (interval && !interval.firstDoseTime) return { ok: false, code: "anchor_required", message: `Enter the first dose time — doses then follow every ${interval.hours} hours.` };

  const first = interval ? interval.firstDoseTime! : [...times].sort()[0];
  const startDate = input.startDate ?? s.startDate ?? defaultStartDate(first, now, s.timeZone);
  const changed = JSON.stringify([slots, interval, startDate]) !== JSON.stringify([s.slots, s.interval, s.startDate]) || s.status !== "active";
  const adjusted = slots.some((x) => x.source === "doctor_adjusted") || (!!input.startDate && input.startDate !== s.startDate);
  const next: MedicationSchedule = {
    ...s, slots, interval, startDate, endDate: interval ? null : addDays(startDate, (s.durationDays ?? 1) - 1),
    status: "active", needsInput: null, reason: null, cancelledReason: null,
    timingSource: interval ? "interval_anchor" : adjusted ? "doctor_adjusted" : s.timingSource,
    acceptedAt: s.acceptedAt && !changed ? s.acceptedAt : now, acceptedBy: "doctor",
    version: changed ? s.version + 1 : s.version, updatedAt: changed ? now : s.updatedAt,
  };
  if (interval) {
    const last = Date.parse(zonedToUtc(startDate, interval.firstDoseTime!, s.timeZone)) + ((next.administrations ?? 1) - 1) * interval.hours * 3600_000;
    next.endDate = utcToZoned(new Date(last).toISOString(), s.timeZone).date;
  }
  return { ok: true, schedule: next };
}

/** Every planned administration for an accepted schedule (deterministic ids => idempotent writes). */
export function generateEvents(s: MedicationSchedule, now: string): ScheduledDoseEvent[] {
  if (s.status !== "active" || !s.startDate || !s.durationDays) return [];
  const mk = (scheduledAt: string, quantity: string, slotKey: string): ScheduledDoseEvent => {
    const local = utcToZoned(scheduledAt, s.timeZone);
    return {
      id: `${s.id}_${local.date}_${local.time.replace(":", "")}_${slotKey}`,
      patientId: s.patientId, prescriptionId: s.prescriptionId, prescriptionRevision: s.prescriptionRevision, medicineId: s.medicineId, scheduleId: s.id,
      scheduledAt, localDate: local.date, localTime: local.time, timeZone: s.timeZone,
      unitsPerAdministration: quantity, unitType: s.unitType, instructionRef: s.instructionRef,
      status: "scheduled", statusReason: null, createdAt: now, updatedAt: now, synthetic: true,
    };
  };
  if (s.kind === "interval" && s.interval?.firstDoseTime) {
    const start = Date.parse(zonedToUtc(s.startDate, s.interval.firstDoseTime, s.timeZone));
    return Array.from({ length: s.administrations ?? 0 }, (_, i) => mk(new Date(start + i * s.interval!.hours * 3600_000).toISOString(), s.interval!.quantity, `i${i + 1}`));
  }
  const out: ScheduledDoseEvent[] = [];
  for (let day = 0; day < s.durationDays; day++) {
    const date = addDays(s.startDate, day);
    for (const slot of s.slots) out.push(mk(zonedToUtc(date, slot.time!, s.timeZone), slot.quantity, slot.key));
  }
  return out.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

/**
 * Reconcile a schedule's stored events with its current configuration:
 *  - new events are created (deterministic ids: re-running is a no-op),
 *  - FUTURE scheduled events no longer in the plan are cancelled,
 *  - past events are never touched (history is preserved),
 *  - when rescheduling an active course, new events in the past are not created.
 */
export function reconcileEvents(s: MedicationSchedule, existing: ScheduledDoseEvent[], now: string, opts: { cancelAllFuture?: string } = {}): ScheduledDoseEvent[] {
  const mine = existing.filter((e) => e.scheduleId === s.id);
  const nowMs = Date.parse(now);
  const future = (e: ScheduledDoseEvent) => Date.parse(e.scheduledAt) > nowMs;
  if (opts.cancelAllFuture) return mine.filter((e) => e.status === "scheduled" && future(e)).map((e) => ({ ...e, status: "cancelled" as const, statusReason: opts.cancelAllFuture!, updatedAt: now }));
  const planned = generateEvents(s, now);
  const plannedIds = new Set(planned.map((e) => e.id));
  const byId = new Map(mine.map((e) => [e.id, e]));
  const writes: ScheduledDoseEvent[] = [];
  const firstActivation = mine.length === 0;
  for (const e of planned) {
    const prev = byId.get(e.id);
    if (prev?.status === "scheduled") continue; // idempotent
    if (!firstActivation && !future(e)) continue; // do not back-fill the past when rescheduling
    writes.push(prev ? { ...e, createdAt: prev.createdAt } : e);
  }
  for (const e of mine) if (e.status === "scheduled" && future(e) && !plannedIds.has(e.id)) writes.push({ ...e, status: "cancelled", statusReason: "rescheduled", updatedAt: now });
  return writes;
}

/** Schedule supersession when its prescription revision is superseded: future events invalidated, past kept. */
export function supersedeSchedule(s: MedicationSchedule, events: ScheduledDoseEvent[], now: string): { schedule: MedicationSchedule | null; events: ScheduledDoseEvent[] } {
  if (s.status === "superseded" || s.status === "cancelled" || s.status === "completed") return { schedule: null, events: [] };
  const nowMs = Date.parse(now);
  return {
    schedule: { ...s, status: "superseded", updatedAt: now },
    events: events.filter((e) => e.scheduleId === s.id && e.status === "scheduled" && Date.parse(e.scheduledAt) > nowMs).map((e) => ({ ...e, status: "superseded" as const, statusReason: "prescription_revision_superseded", updatedAt: now })),
  };
}

/** Readable dose line for the schedule card, from the approved fields only. */
export const slotSummary = (s: MedicationSchedule) => s.slots.map((x) => `${x.time ? fmtTime12(x.time) : "time needed"}: ${x.quantity} ${s.unitType ?? ""}`.trim());
