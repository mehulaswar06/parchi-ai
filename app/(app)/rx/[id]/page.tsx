"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, BellRing, FileQuestion, PencilLine, ShieldCheck, Trash2 } from "lucide-react";
import { ConfirmedOutputs } from "@/components/ConfirmedOutputs";
import { ReminderSchedule } from "@/components/ReminderSchedule";
import { CorrectionBox, ReviewEditor, TimingChart } from "@/components/ReviewEditor";
import { Badge, Button, Card, Empty, LinkButton, Loading, fmtDateTime } from "@/components/ui";
import { calculateQuantity } from "@/lib/medicines/quantity";
import { ingredientLabel } from "@/lib/validate";
import type { IssuedCode } from "@/lib/confirmClient";
import { actions, isConfirmed, useDB } from "@/lib/store";

export default function PrescriptionPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const db = useDB();
  const [issued, setIssued] = useState<IssuedCode | null>(null);
  const [issueNote, setIssueNote] = useState<string | null>(null);
  if (!db) return <Loading />;

  const rx = db.prescriptions.find((r) => r.id === id);
  const patient = rx && db.patients.find((p) => p.id === rx.patientId);
  if (!rx || !patient)
    return <Empty icon={<FileQuestion className="h-6 w-6" />} title="Prescription not found" body="It may have been discarded, or the sample data was reset." action={<LinkButton href="/dashboard">Back to dashboard</LinkButton>} />;

  const confirmed = isConfirmed(rx);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/dashboard" className="mb-2 inline-flex items-center gap-1 text-sm text-muted hover:text-teal-900"><ArrowLeft className="h-4 w-4" /> Dashboard</Link>
          <h1 className="font-display text-3xl font-semibold text-teal-950">{patient.name}</h1>
          <p className="text-sm text-muted">
            {patient.age ?? "—"} y · {patient.sex} · prefers {patient.language === "hi" ? "Hindi" : "Marathi"} · {patient.phone || "no phone number"} · created {fmtDateTime(rx.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {confirmed ? <Badge tone="green"><ShieldCheck className="h-3.5 w-3.5" /> Doctor-confirmed</Badge> : <Badge tone="amber">Draft, not yet approved</Badge>}
          {rx.seeded && <Badge>Sample</Badge>}
          <Button variant="danger" className="px-3 py-1.5 text-xs" onClick={() => { actions.deleteRx(rx.id); router.push("/dashboard"); }}><Trash2 className="h-3.5 w-3.5" /> Discard</Button>
        </div>
      </div>

      {!confirmed ? (
        <ReviewEditor rx={rx} patient={patient} onIssued={(c, note) => { setIssued(c); setIssueNote(note ?? null); }} />
      ) : (
        <>
          {issued && issued.rxId === rx.id && (
            <Card className="border-teal-900/20 bg-teal-50 p-5" role="status">
              <p className="text-xs font-semibold uppercase tracking-wide text-teal-900">Patient’s 6-digit PIN (revision {issued.version}) · shown only once</p>
              <p className="my-2 font-mono text-4xl font-bold tracking-[0.3em] text-teal-950">{issued.code}</p>
              <p className="text-sm text-teal-900">Give this PIN to the patient. They enter it on the call to hear their instructions. Valid until {fmtDateTime(issued.expiresAt)}. It won&apos;t be shown again, and approving a new revision cancels it.</p>
              <Button variant="secondary" className="mt-3 px-3 py-1.5 text-xs" onClick={() => setIssued(null)}>I’ve noted it down</Button>
            </Card>
          )}
          {issueNote && !issued && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Approved on this device only: {issueNote} No PIN was issued.</p>}
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-200 bg-emerald-50 px-5 py-3">
              <span className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                <ShieldCheck className="h-5 w-5" /> Confirmed by {rx.confirmation!.doctorName} · {fmtDateTime(rx.confirmation!.at)}
              </span>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => actions.reopen(rx.id)}><PencilLine className="h-3.5 w-3.5" /> Edit (needs approval again)</Button>
                <LinkButton href="/followups" variant="secondary" className="px-3 py-1.5 text-xs"><BellRing className="h-3.5 w-3.5" /> Follow-up</LinkButton>
              </div>
            </div>
            <div className="space-y-4 p-5 sm:p-6">
              <p><span className="text-xs font-semibold uppercase tracking-wide text-muted">Diagnosis / complaint</span><br /><span className="font-medium">{rx.draft.diagnosis ?? "Not recorded"}</span></p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-sm">
                  <thead><tr className="text-left text-xs uppercase tracking-wide text-muted">{["Medicine", "Strength", "Units per dose", "Frequency", "Food timing", "Duration", "Total"].map((h) => <th key={h} className="border-b border-line pb-2 pr-3 font-semibold">{h}</th>)}</tr></thead>
                  <tbody>
                    {rx.draft.medicines.map((m) => (
                      <tr key={m.id} className="border-b border-line">
                        <td className="py-2.5 pr-3"><span className="font-semibold text-teal-950">{m.name}</span>{ingredientLabel(m.catalogId) && <span className="block text-xs text-muted">{ingredientLabel(m.catalogId)}</span>}</td>
                        <td className="pr-3">{m.strength}</td><td className="pr-3">{m.dose}</td><td className="pr-3">{m.frequency}</td><td className="pr-3">{m.timing ?? "Not specified"}</td><td className="pr-3">{m.duration_days} days</td>
                        <td>{(() => { const q = calculateQuantity(m); return q.status === "calculated" ? <span title={q.expression}><span className="font-semibold">{q.totalLabel}</span><span className="block font-mono text-[10px] text-muted">{q.expression}</span></span> : <span className="text-xs text-muted">Not calculated</span>; })()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TimingChart medicines={rx.draft.medicines} />
              <div className="grid gap-4 sm:grid-cols-2">
                <p><span className="text-xs font-semibold uppercase tracking-wide text-muted">Advice</span><br />{rx.draft.advice.length ? rx.draft.advice.join(" ") : "None"}</p>
                <p><span className="text-xs font-semibold uppercase tracking-wide text-muted">Follow-up</span><br />{rx.draft.follow_up_days ? `After ${rx.draft.follow_up_days} days` : "Not specified"}</p>
              </div>
              <p className="text-[11px] text-muted">{rx.confirmation!.doctorLabel} · fingerprint {rx.confirmation!.fingerprint} · this approval record is not a legal electronic signature.</p>
            </div>
          </Card>
          <CorrectionBox rx={rx} confirmed onApplied={() => { setIssued(null); setIssueNote(null); }} />
          <ReminderSchedule rx={rx} patient={patient} />
          <ConfirmedOutputs rx={rx} patient={patient} />
        </>
      )}
    </div>
  );
}
