"use client";

import { useState } from "react";
import { AlarmClock, BellOff, BellRing, CalendarDays, Check, Clock3, Info, Loader2, Pencil } from "lucide-react";
import { fmtTime12, type MedicationSchedule, type ScheduledDoseEvent } from "@/lib/schedule/engine";
import { actions, useDB } from "@/lib/store";
import type { Patient, Prescription } from "@/lib/types";
import { Badge, Button, Card, SectionTitle } from "./ui";

/**
 * Reminder schedule for a doctor-confirmed prescription. Reminder times are COMMUNICATION windows only:
 * dose, frequency, duration and food instructions come unchanged from the approved revision.
 */
const fmtDate = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }) : "—");
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function ReminderSchedule({ rx, patient }: { rx: Prescription; patient: Patient }) {
  const db = useDB();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!db || !rx.confirmation?.revision) return null;
  const revision = rx.confirmation.revision;
  const schedules = db.schedules.filter((s) => s.prescriptionId === rx.id && s.prescriptionRevision === revision);
  const revMeds = db.revisions.find((r) => r.prescriptionId === rx.id && r.revision === revision)?.medicines ?? [];
  const ordered = revMeds.map((m) => schedules.find((s) => s.medicineId === m.id)).filter(Boolean) as MedicationSchedule[];
  const ready = ordered.filter((s) => s.status === "pending_acceptance" && !s.needsInput);

  const run = async (key: string, fn: () => Promise<{ ok: boolean; message?: string }>) => {
    setBusy(key); setError(null);
    const r = await fn();
    setBusy(null);
    if (!r.ok) setError(r.message ?? "Could not update the reminder schedule.");
  };

  return (
    <Card className="p-5 sm:p-6">
      <SectionTitle
        eyebrow="Care continues"
        title={<span className="flex items-center gap-2"><AlarmClock className="h-5 w-5 text-emerald-700" /> Medication reminders</span>}
        action={ready.length > 1 ? (
          <Button className="px-3 py-2 text-xs" disabled={!!busy} onClick={() => run("all", async () => { for (const s of ready) { const r = await actions.acceptSchedule(s.id); if (!r.ok) return r; } return { ok: true }; })}>
            {busy === "all" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5" />} Enable all suggested reminders
          </Button>
        ) : undefined}
      />
      <p className="-mt-2 mb-4 text-xs text-muted">Suggested times are reminder (communication) times only, in {ordered[0]?.timeZone ?? "Asia/Kolkata"}. Dose, frequency, duration and food instructions are exactly as you approved them. No messages are sent in this prototype.</p>

      {!patient.communicationConsent && (
        <p className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          {patient.name} has not agreed to follow-up messages. You can prepare the schedule, but no reminder becomes eligible to send until that consent is recorded (Patients → Edit).
        </p>
      )}
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

      {ordered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line p-5 text-center text-sm text-muted">
          No reminder schedule has been prepared for this approved revision yet.
          <div className="mt-3"><Button variant="secondary" className="px-3 py-2 text-xs" disabled={!!busy} onClick={() => run("propose", () => actions.proposeSchedules(rx.id))}>{busy === "propose" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarDays className="h-3.5 w-3.5" />} Prepare reminder schedule</Button></div>
        </div>
      ) : (
        <div className="space-y-3">
          {ordered.map((s) => {
            const med = revMeds.find((m) => m.id === s.medicineId)!;
            return <ScheduleRow key={s.id} s={s} med={med} events={db.doseEvents.filter((e) => e.scheduleId === s.id)} busy={busy} run={run} />;
          })}
        </div>
      )}
    </Card>
  );
}

function ScheduleRow({ s, med, events, busy, run }: {
  s: MedicationSchedule; med: { verifiedName: string | null; spokenName: string; strength: string | null; dosageForm: string | null; doseQuantity: string | null; frequency: string | null; durationDays: number | null; foodTiming: string | null; quantity: { totalLabel: string | null } };
  events: ScheduledDoseEvent[]; busy: string | null; run: (k: string, fn: () => Promise<{ ok: boolean; message?: string }>) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [times, setTimes] = useState<Record<string, string>>(() => Object.fromEntries(s.slots.map((x) => [x.key, x.time ?? ""])));
  const [startDate, setStartDate] = useState(s.startDate ?? "");
  const [anchor, setAnchor] = useState(s.interval?.firstDoseTime ?? "");
  const nowIso = new Date().toISOString();
  const upcoming = events.filter((e) => e.status === "scheduled" && e.scheduledAt > nowIso);
  const scheduled = events.filter((e) => e.status === "scheduled");
  const name = med.verifiedName ?? med.spokenName;
  const needsInput = editing || !!s.needsInput;
  const tone = { active: "green", pending_acceptance: "amber", not_schedulable: "neutral", cancelled: "neutral", superseded: "neutral", completed: "teal" } as const;
  const statusLabel = { active: "Reminders on", pending_acceptance: "Awaiting your acceptance", not_schedulable: "Not scheduled", cancelled: "Reminders skipped", superseded: "Replaced by a newer version", completed: "Course completed" }[s.status];

  const save = () => run(s.id, () => actions.acceptSchedule(s.id, {
    ...(s.slots.length ? { times: Object.fromEntries(Object.entries(times).filter(([, t]) => t)) } : {}),
    ...(startDate ? { startDate } : {}),
    ...(s.interval ? (anchor ? { firstDoseTime: anchor } : {}) : {}),
  }).then((r) => { if (r.ok) setEditing(false); return r; }));

  return (
    <div className={`rounded-2xl border p-4 ${s.status === "active" ? "border-emerald-200 bg-emerald-50/40" : "border-line bg-white"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display text-base font-semibold uppercase tracking-wide text-teal-950">{name}{med.strength ? ` ${med.strength}` : ""}</p>
          <p className="text-sm text-teal-900">
            {[med.doseQuantity, med.frequency, med.durationDays ? `for ${plural(med.durationDays, "day")}` : null].filter(Boolean).join(", ")}
            {med.dosageForm ? ` · ${med.dosageForm}` : ""}{med.foodTiming ? ` · ${med.foodTiming}` : ""}
          </p>
        </div>
        <Badge tone={tone[s.status]}>{statusLabel}</Badge>
      </div>

      {s.status === "not_schedulable" || s.status === "superseded" ? (
        <p className="mt-2 text-sm text-muted">{s.reason ?? "This schedule belongs to an earlier approved revision."} The prescription itself remains approved.</p>
      ) : (
        <>
          <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{s.status === "active" ? "Reminder times" : "Suggested reminders"}</p>
              {s.kind === "interval" ? (
                needsInput ? (
                  <label className="flex flex-wrap items-center gap-2 text-sm">
                    <span>First dose at</span>
                    <input type="time" className="field w-32 py-1.5" value={anchor} onChange={(e) => setAnchor(e.target.value)} aria-label="First dose time" />
                    <span className="text-xs text-muted">then every {s.interval!.hours} hours (dictated interval, unchanged)</span>
                  </label>
                ) : (
                  <p className="text-sm text-teal-950">From {fmtTime12(s.interval!.firstDoseTime!)}, every {s.interval!.hours} hours · {s.interval!.quantity} {s.unitType ?? ""}</p>
                )
              ) : (
                <ul className="space-y-1.5">
                  {s.slots.map((x) => (
                    <li key={x.key} className="flex flex-wrap items-center gap-2 text-sm">
                      {needsInput ? (
                        <input type="time" className="field w-32 py-1.5" value={times[x.key] ?? ""} onChange={(e) => setTimes({ ...times, [x.key]: e.target.value })} aria-label={`${x.label} reminder time`} />
                      ) : (
                        <span className="inline-flex min-w-20 items-center gap-1 font-semibold text-teal-950"><Clock3 className="h-3.5 w-3.5 text-emerald-700" />{x.time ? fmtTime12(x.time) : "—"}</span>
                      )}
                      <span className="text-teal-900">{x.quantity} {s.unitType ?? ""}</span>
                      <span className="text-xs text-muted">{x.label}{x.source === "doctor_adjusted" ? " · adjusted" : ""}</span>
                    </li>
                  ))}
                </ul>
              )}
              {needsInput && (
                <label className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <span>Start date</span>
                  <input type="date" className="field w-40 py-1.5" value={startDate} onChange={(e) => setStartDate(e.target.value)} aria-label="Start date" />
                </label>
              )}
              {s.reason && s.status === "pending_acceptance" && <p className="mt-2 text-xs text-amber-900">{s.reason}</p>}
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted">Start</dt><dd className="font-medium text-teal-950">{fmtDate(s.startDate)}</dd>
              <dt className="text-muted">End</dt><dd className="font-medium text-teal-950">{fmtDate(s.endDate)}</dd>
              <dt className="text-muted">Doses</dt><dd className="font-medium text-teal-950">{s.administrations ?? "—"}</dd>
              <dt className="text-muted">Course total</dt>
              <dd className="font-medium text-teal-950">{med.quantity.totalLabel ?? (s.totalUnits ? `${s.totalUnits} ${s.unitType ?? ""}` : "—")}{s.reconciliation === "differs" && <span className="block text-xs text-red-700">Differs from the approved total — check.</span>}</dd>
              {s.status === "active" && <><dt className="text-muted">Upcoming</dt><dd className="font-medium text-teal-950">{upcoming.length} of {scheduled.length}{upcoming[0] ? ` · next ${fmtDate(upcoming[0].localDate)} ${fmtTime12(upcoming[0].localTime)}` : ""}</dd></>}
            </dl>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {(s.status === "pending_acceptance" || s.status === "cancelled") && !needsInput && (
              <Button className="px-3 py-2 text-xs" disabled={!!busy} onClick={() => run(s.id, () => actions.acceptSchedule(s.id))}>
                {busy === s.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Enable reminders
              </Button>
            )}
            {needsInput ? (
              <>
                <Button className="px-3 py-2 text-xs" disabled={!!busy} onClick={save}>{busy === s.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Save &amp; enable</Button>
                {editing && <Button variant="ghost" className="px-3 py-2 text-xs" onClick={() => setEditing(false)}>Cancel</Button>}
              </>
            ) : (s.status === "pending_acceptance" || s.status === "active") && (
              <Button variant="secondary" className="px-3 py-2 text-xs" onClick={() => setEditing(true)}><Pencil className="h-3.5 w-3.5" /> Adjust times</Button>
            )}
            {(s.status === "pending_acceptance" || s.status === "active") && (
              <Button variant="ghost" className="px-3 py-2 text-xs" disabled={!!busy} onClick={() => run(`skip-${s.id}`, () => actions.skipSchedule(s.id))}><BellOff className="h-3.5 w-3.5" /> Skip reminders</Button>
            )}
          </div>

          {scheduled.length > 0 && (
            <details className="mt-3 text-xs text-muted">
              <summary className="cursor-pointer font-semibold">Scheduled administrations ({scheduled.length})</summary>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {scheduled.map((e) => <li key={e.id}>{fmtDate(e.localDate)} · {fmtTime12(e.localTime)} — {e.unitsPerAdministration} {e.unitType ?? ""}</li>)}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
