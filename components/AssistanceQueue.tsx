"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, CheckCircle2, PhoneCall } from "lucide-react";
import { Badge, Button, Card, Empty, fmtDateTime } from "@/components/ui";
import type { AssistanceItem } from "@/lib/assistance";
import { EMERGENCY_INSTRUCTION } from "@/lib/emergency";
import type { AssistanceState } from "@/lib/useAssistance";

function Item({ r, onResolve }: { r: AssistanceItem; onResolve: (id: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const resolve = async () => { setBusy(true); setErr(null); try { await onResolve(r.id); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  const o = r.outcome;
  return (
    <Card className={`p-4 ${r.urgent ? "border-red-400 bg-red-50/60" : "border-amber-300 bg-amber-50/40"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {r.urgent && <Badge tone="red"><AlertTriangle className="h-3.5 w-3.5" /> Urgent</Badge>}
            {r.patientId ? <Link href={`/activity?patient=${encodeURIComponent(r.patientId)}`} className="font-semibold text-teal-950 hover:underline">{r.patientName}</Link> : <span className="font-semibold text-teal-950">{r.patientName}</span>}
          </div>
          <p className="mt-0.5 text-xs text-muted">{r.channel === "whatsapp" ? "WhatsApp" : "Call"} · {fmtDateTime(r.createdAt)}</p>
          {r.message && <p className="mt-1.5 text-sm">{r.message}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {r.hasRecording && <a href={`/api/assistance/recording?id=${encodeURIComponent(r.id)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-xs font-medium text-teal-900 hover:bg-white"><PhoneCall className="h-3.5 w-3.5" /> Recording</a>}
          <Button variant="secondary" className="px-3 py-1.5 text-xs" disabled={busy} onClick={resolve}><CheckCircle2 className="h-3.5 w-3.5" /> {busy ? "Resolving…" : "Resolve"}</Button>
        </div>
      </div>
      {r.urgent && (
        <p className="mt-3 rounded-xl bg-red-100 p-3 text-sm text-red-900" role="alert">
          The patient used emergency words: <strong>{r.emergencyTerms.join(", ")}</strong>. Parchi does not assess symptoms. Contact the patient now; they should call 108 or 112 if this is an emergency. ({EMERGENCY_INSTRUCTION.en})
        </p>
      )}
      {o && (
        <div className="mt-3 space-y-2 text-sm">
          {o.summary && <p><span className="font-medium text-teal-950">Summary: </span>{o.summary}</p>}
          {o.answers.length > 0 && <ul className="text-xs text-muted">{o.answers.map((a) => <li key={a.question}>{a.question}: <span className="text-teal-950">{a.answer}</span></li>)}</ul>}
          {o.transcript ? (
            <details className="rounded-xl border border-line bg-white p-3" open={r.urgent}>
              <summary className="cursor-pointer text-xs font-medium text-teal-900">Transcript</summary>
              <p className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap text-sm" lang="hi">{o.transcript}</p>
            </details>
          ) : <p className="text-xs text-muted">No transcript was saved for this call.</p>}
        </div>
      )}
      {!o && <p className="mt-2 text-xs text-muted">No transcript: raised by a key press or message reply.</p>}
      {err && <p className="mt-2 text-xs text-red-700" role="alert">{err}</p>}
    </Card>
  );
}

/** Open help requests from the database, already ordered by the server (urgent first, longest waiting first). `quietWhenEmpty` hides the block when there is nothing to show. */
export function AssistanceQueueList({ state, resolve, quietWhenEmpty = false }: { state: AssistanceState; resolve: (id: string) => Promise<void>; quietWhenEmpty?: boolean }) {
  if (state.kind === "loading") return quietWhenEmpty ? null : <p className="text-sm text-muted">Loading help requests…</p>;
  if (state.kind === "unavailable") return quietWhenEmpty ? null : <p className="text-sm text-muted">Help requests from calls need the database. {state.message}</p>;
  if (state.kind === "error") return <p className="text-sm text-red-700" role="alert">{state.message}</p>;
  const { items } = state.queue;
  if (items.length === 0) return quietWhenEmpty ? null : <Empty icon={<CheckCircle2 className="h-6 w-6" />} title="No open help requests" body="When a patient asks for help on a call or WhatsApp, it appears here with the transcript." />;
  return <div className="space-y-3" aria-live="polite">{items.map((r) => <Item key={r.id} r={r} onResolve={resolve} />)}</div>;
}
