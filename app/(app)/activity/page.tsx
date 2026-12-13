"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Activity, AlertTriangle, Phone } from "lucide-react";
import { DoseReminderDialog } from "@/components/DoseReminderDialog";
import { Badge, Button, Card, Empty, Loading, SectionTitle, fmtDateTime } from "@/components/ui";
import type { ActivityResponse, DoseView, TimelineItem } from "@/lib/activity";
import { isConfirmed, useDB } from "@/lib/store";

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
  const [actionMessage, setActionMessage] = useState("");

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

  const callPatient = async () => {
    const rx = db?.prescriptions.find((r) => r.patientId === patientId && isConfirmed(r));
    if (!rx) { setActionMessage("Confirm a prescription before calling."); return; }
    const res = await fetch("/api/calls/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prescriptionId: rx.id, consent: true }) });
    const body = await res.json().catch(() => ({}));
    setActionMessage(res.ok ? "Call requested. Refresh activity to see its status." : body.error ?? "Call could not be started.");
    if (res.ok) void load(true);
  };
  const resolve = async (requestId: string) => {
    const res = await fetch("/api/activity/assistance/resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ patientId, requestId }) });
    setActionMessage(res.ok ? "Request resolved." : "Could not resolve the request.");
    if (res.ok) void load(true);
  };

  if (!db) return <Loading />;
  const patient = db.patients.find((p) => p.id === patientId);

  return (
    <div className="space-y-6">
      <SectionTitle eyebrow="Calls, access, assistance, adherence" title="Patient 360" action={
        <select aria-label="Choose a patient" className="rounded-xl border border-line bg-white px-3 py-2 text-sm" value={patientId} onChange={(e) => router.replace(e.target.value ? `/activity?patient=${encodeURIComponent(e.target.value)}` : "/activity")}>
          <option value="">Choose a patient…</option>
          {db.patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      } />
      {patientId && <div className="flex items-center gap-3"><Button onClick={() => void callPatient()}><Phone className="h-4 w-4" /> Call patient</Button>{actionMessage && <p role="status" className="text-sm text-muted">{actionMessage}</p>}</div>}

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
                      <div className="flex items-center justify-between gap-2"><Badge tone={r.open ? "red" : "green"}>{r.open ? "Open" : "Resolved"}</Badge><span className="text-xs text-muted">{r.channel} · {fmtDateTime(r.createdAt)}</span></div>
                      {r.message && <p className="mt-1.5">{r.message}</p>}
                      {r.open && <Button variant="secondary" className="mt-2 px-3 py-1.5 text-xs" onClick={() => void resolve(r.id)}>Mark resolved</Button>}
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
              <h3 className="font-display text-lg font-semibold text-teal-950">Calls · {d.calls.length} total · {d.calls.filter((c) => c.direction === "incoming").length} incoming · {d.calls.filter((c) => c.direction === "outgoing").length} outgoing</h3>
              {d.calls.length === 0 ? <p className="mt-2 text-sm text-muted">No calls placed.</p> : (
                <ul className="mt-3 space-y-3">
                  {d.calls.map((c) => (
                    <li key={c.key} className="rounded-xl border border-line p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium text-teal-950">{c.direction === "incoming" ? "Incoming" : "Outgoing"} {c.kind === "reminder" ? "dose reminder" : "prescription call"} · {fmtDateTime(c.startedAt)}</span>
                        <Badge tone={c.status.tone}>{c.status.label}</Badge>
                      </div>
                      <p className="text-xs text-muted">Prescription {c.prescriptionId ?? "—"} · Duration {c.durationSeconds === null ? "pending" : `${Math.floor(c.durationSeconds / 60)}m ${c.durationSeconds % 60}s`}</p>
                      {c.concernSummary && <p className="mt-2 text-sm">Concern: {c.concernSummary}</p>}
                      {(c.helpRequested || c.callbackRequested) && <p className="mt-1 text-xs text-red-700">{c.helpRequested ? "Assistance requested" : ""}{c.helpRequested && c.callbackRequested ? " · " : ""}{c.callbackRequested ? "Callback requested" : ""}</p>}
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
