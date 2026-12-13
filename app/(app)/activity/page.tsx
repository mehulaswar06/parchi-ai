"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Activity, AlertTriangle, Phone } from "lucide-react";
import { DoseReminderDialog } from "@/components/DoseReminderDialog";
import { Badge, Button, Card, Empty, Loading, SectionTitle, fmtDateTime } from "@/components/ui";
import type { ActivityResponse, DoseView, TimelineItem } from "@/lib/activity";
import { useDB } from "@/lib/store";

type State = { kind: "idle" } | { kind: "loading" } | { kind: "ready"; data: ActivityResponse } | { kind: "unavailable"; message: string } | { kind: "error"; message: string };

function Timeline({ items }: { items: TimelineItem[] }) {
  if (!items.length) return <p className="text-xs text-muted">No events yet.</p>;
  return (
    <ol className="space-y-1">
      {items.map((e, i) => (
        <li key={`${e.type}-${i}`} className="flex items-center justify-between gap-3 text-sm">
          <Badge tone={e.tone}>{e.label}</Badge>
          <span className="text-xs text-muted">{fmtDateTime(e.at)}</span>
        </li>
      ))}
    </ol>
  );
}

function ActivityView() {
  const db = useDB();
  const router = useRouter();
  const params = useSearchParams();
  const patientId = params.get("patient") ?? "";
  const [state, setState] = useState<State>({ kind: "idle" });
  const [remind, setRemind] = useState<DoseView | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!patientId) { setState({ kind: "idle" }); return; }
    if (!quiet) setState({ kind: "loading" });
    try {
      const res = await fetch(`/api/activity?patientId=${encodeURIComponent(patientId)}`);
      const body = await res.json().catch(() => ({}));
      if (res.status === 503) setState({ kind: "unavailable", message: body.error ?? "Activity needs the database." });
      else if (!res.ok) setState({ kind: "error", message: body.error ?? `Could not load activity (HTTP ${res.status}).` });
      else setState({ kind: "ready", data: body as ActivityResponse });
    } catch { setState({ kind: "error", message: "Could not reach the server." }); }
  }, [patientId]);
  useEffect(() => { void load(); }, [load]);

  if (!db) return <Loading />;
  const patient = db.patients.find((p) => p.id === patientId);

  return (
    <div className="space-y-6">
      <SectionTitle eyebrow="Calls, access, assistance, adherence" title="Patient activity" action={
        <select aria-label="Choose a patient" className="rounded-xl border border-line bg-white px-3 py-2 text-sm" value={patientId} onChange={(e) => router.replace(e.target.value ? `/activity?patient=${encodeURIComponent(e.target.value)}` : "/activity")}>
          <option value="">Choose a patient…</option>
          {db.patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      } />

      {state.kind === "idle" && <Empty icon={<Activity className="h-6 w-6" />} title="Choose a patient" body="See their calls, inbound access, assistance requests and dose adherence." />}
      {state.kind === "loading" && <Loading label="Loading activity…" />}
      {state.kind === "unavailable" && <Empty icon={<AlertTriangle className="h-6 w-6" />} title="Activity is not available" body={`${state.message} Calls, access logs and adherence are stored in the database; in the keyless demo there is nothing to show.`} />}
      {state.kind === "error" && <Empty icon={<AlertTriangle className="h-6 w-6" />} title="Could not load activity" body={state.message} action={<Button variant="secondary" onClick={() => load()}>Try again</Button>} />}

      {state.kind === "ready" && (() => {
        const d = state.data;
        const a = d.adherence;
        const none = !d.calls.length && !d.access.length && !d.assistance.length && !d.doses.length;
        if (none) return <Empty icon={<Activity className="h-6 w-6" />} title="Nothing recorded yet" body={d.patientKnown ? "No calls, access events, assistance requests or doses for this patient yet. Doses appear after a prescription is confirmed." : "This patient has no confirmed prescription on the server yet."} />;
        return (
          <>
            <Card className="p-5">
              <h3 className="font-display text-lg font-semibold text-teal-950">Assistance requests</h3>
              {d.assistance.length === 0 ? <p className="mt-2 text-sm text-muted">None.</p> : (
                <ul className="mt-3 space-y-2">
                  {d.assistance.map((r) => (
                    <li key={r.id} className={`rounded-xl border p-3 text-sm ${r.open ? "border-red-200 bg-red-50" : "border-line"}`}>
                      <div className="flex items-center justify-between gap-2"><Badge tone={r.open ? "red" : "green"}>{r.open ? (r.urgent ? "Open · urgent" : "Open") : "Resolved"}</Badge><span className="text-xs text-muted">{r.channel} · {fmtDateTime(r.createdAt)}</span></div>
                      {r.message && <p className="mt-1.5">{r.message}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-lg font-semibold text-teal-950">Dose adherence</h3>
                <p className="text-sm text-muted">{a.takenPercent === null ? "No doses due yet" : `${a.taken} of ${a.due} due doses reported taken (${a.takenPercent}%)`}</p>
              </div>
              {a.due > 0 && <p className="mt-1 text-xs text-muted">Not taken {a.notTaken} · help {a.helpRequested} · no response {a.noResponse} · pending {a.pending}</p>}
              {d.adherenceByPrescription.length > 0 && (
                <ul className="mt-3 grid gap-2 sm:grid-cols-2" aria-label="Adherence per prescription">
                  {d.adherenceByPrescription.map((x) => (
                    <li key={x.prescriptionId} className="rounded-xl border border-line p-3 text-sm">
                      <p className="font-medium text-teal-950">Prescription of {fmtDateTime(x.createdAt)}</p>
                      <p className="truncate text-xs text-muted">{x.medicines.join(", ")}</p>
                      <dl className="mt-2 grid grid-cols-4 gap-1 text-center">
                        <div><dd className="font-display text-xl font-semibold text-emerald-700">{x.counts.taken}</dd><dt className="text-[11px] text-muted">Taken</dt></div>
                        <div><dd className="font-display text-xl font-semibold text-amber-700">{x.counts.missed}</dd><dt className="text-[11px] text-muted">Missed</dt></div>
                        <div><dd className="font-display text-xl font-semibold text-slate-600">{x.counts.noResponse}</dd><dt className="text-[11px] text-muted">No response</dt></div>
                        <div><dd className="font-display text-xl font-semibold text-red-700">{x.counts.help}</dd><dt className="text-[11px] text-muted">Help</dt></div>
                      </dl>
                      <p className="mt-1 text-xs text-muted">{x.counts.due === 0 ? "No doses due yet" : `${x.counts.taken} of ${x.counts.due} due doses taken`}{x.counts.pending ? ` · ${x.counts.pending} still pending` : ""}</p>
                    </li>
                  ))}
                </ul>
              )}
              {d.doses.length === 0 ? <p className="mt-2 text-sm text-muted">No doses scheduled.</p> : (
                <ul className="mt-3 divide-y divide-line">
                  {d.doses.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span><span className="font-medium text-teal-950">{x.medicine}</span>{x.dose ? ` · ${x.dose}` : ""}<span className="block text-xs text-muted">{x.scheduledAt ? `Due ${fmtDateTime(x.scheduledAt)}` : "No due time"}</span></span>
                      <span className="flex items-center gap-2">
                        <Badge tone={x.tone}>{x.label}</Badge>
                        {x.remindable && <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setRemind(x)}><Phone className="h-3.5 w-3.5" /> Call reminder now</Button>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="p-5">
              <h3 className="font-display text-lg font-semibold text-teal-950">Outbound calls</h3>
              {d.calls.length === 0 ? <p className="mt-2 text-sm text-muted">No calls placed.</p> : (
                <ul className="mt-3 space-y-3">
                  {d.calls.map((c) => (
                    <li key={c.key} className="rounded-xl border border-line p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium text-teal-950">{c.kind === "reminder" ? "Dose reminder" : "Follow-up"} · {fmtDateTime(c.startedAt)}</span>
                        <Badge tone={c.status.tone}>{c.status.label}</Badge>
                      </div>
                      <Timeline items={c.timeline} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="p-5">
              <h3 className="font-display text-lg font-semibold text-teal-950">Inbound access (Parchi Suno and WhatsApp)</h3>
              {d.access.length === 0 ? <p className="mt-2 text-sm text-muted">No inbound activity.</p> : (
                <ul className="mt-3 space-y-3">
                  {d.access.map((s) => (
                    <li key={s.n} className="rounded-xl border border-line p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium text-teal-950">{s.channel === "whatsapp" ? "WhatsApp" : "Inbound call"} #{s.n} · {fmtDateTime(s.startedAt)}</span>
                        <Badge tone={s.outcome.tone}>{s.outcome.label}</Badge>
                      </div>
                      <Timeline items={s.events} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </>
        );
      })()}

      {remind && patient && <DoseReminderDialog dose={remind} patientName={patient.name} onClose={() => setRemind(null)} onFinished={() => void load(true)} />}
    </div>
  );
}

export default function ActivityPage() {
  return <Suspense fallback={<Loading />}><ActivityView /></Suspense>;
}
