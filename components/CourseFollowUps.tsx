"use client";

import { AlertTriangle } from "lucide-react";
import { Badge, Card, fmtDateTime } from "@/components/ui";
import type { FollowUpItem } from "@/lib/followUps";
import type { FollowUpAnswers } from "@/lib/schedule/followUp";
import type { FollowUpsState } from "@/lib/useFollowUps";

const LABEL = { condition: "Condition", doctor: "Needs a doctor", meds: "Took medicines regularly" };
const progressText = { pending: "not sent yet", awaiting_reply: "waiting for a reply", answered: "answered", failed: "could not be sent" } as const;

function Answers({ title, a, progress }: { title: string; a: FollowUpAnswers; progress: FollowUpItem["progress"]["voice"] }) {
  const rows: [string, string | undefined][] = [[LABEL.condition, a.condition], [LABEL.doctor, a.needsDoctor === undefined ? undefined : a.needsDoctor ? "yes" : "no"], [LABEL.meds, a.tookRegularly]];
  return (
    <div className="text-sm">
      <p className="font-medium text-teal-950">{title} <span className="text-xs font-normal text-muted">({progressText[progress]})</span></p>
      <ul className="mt-1 text-xs text-muted">{rows.map(([k, v]) => <li key={k}>{k}: <span className="text-teal-950">{v ?? "no answer"}</span></li>)}</ul>
    </div>
  );
}

/** What patients said when their course ended (their own answers, shown as given). A "needs a doctor" answer also appears in the help-request queue. */
export function CourseFollowUpList({ state }: { state: FollowUpsState }) {
  if (state.kind === "loading" || state.kind === "unavailable") return null;
  if (state.kind === "error") return <p className="text-sm text-red-700" role="alert">{state.message}</p>;
  if (state.items.length === 0) return <p className="text-sm text-muted">No courses have ended yet.</p>;
  return (
    <div className="space-y-3" aria-live="polite">
      {state.items.map((f) => (
        <Card key={f.id} className={`p-4 ${f.needsDoctor ? "border-red-300 bg-red-50/50" : ""}`}>
          <div className="flex flex-wrap items-center gap-2">
            {f.needsDoctor && <Badge tone="red"><AlertTriangle className="h-3.5 w-3.5" /> Patient asked for a doctor</Badge>}
            <span className="font-semibold text-teal-950">{f.patientName}</span>
            <span className="text-xs text-muted">course ended {fmtDateTime(f.courseEndedAt)}</span>
          </div>
          {f.emergencyTerms.length > 0 && <p className="mt-2 text-sm text-red-900" role="alert">Emergency words heard on the call: <strong>{f.emergencyTerms.join(", ")}</strong>. Parchi does not assess symptoms.</p>}
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Answers title="WhatsApp" a={f.whatsapp} progress={f.progress.whatsapp} />
            <Answers title="Call" a={f.voice} progress={f.progress.voice} />
          </div>
          {f.summary && <p className="mt-2 text-sm"><span className="font-medium text-teal-950">Call summary: </span>{f.summary}</p>}
          {f.transcript && <details className="mt-2 rounded-xl border border-line bg-white p-3"><summary className="cursor-pointer text-xs font-medium text-teal-900">Call transcript</summary><p className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap text-sm" lang="hi">{f.transcript}</p></details>}
        </Card>
      ))}
    </div>
  );
}
