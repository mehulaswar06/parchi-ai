"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, BellRing, CheckCircle2, Phone, PhoneOff, Smile, X } from "lucide-react";
import { AssistanceQueueList } from "@/components/AssistanceQueue";
import { RealCallDialog } from "@/components/RealCallDialog";
import { Badge, Button, Card, Empty, LinkButton, Loading, SectionTitle, fmtDateTime } from "@/components/ui";
import { FOLLOW_UP_PROMPT_HI } from "@/lib/script";
import { actions, isConfirmed, useDB } from "@/lib/store";
import { useAssistance } from "@/lib/useAssistance";
import type { Patient, Prescription } from "@/lib/types";

export default function FollowUpsPage() {
  const db = useDB();
  const help = useAssistance();
  const [sim, setSim] = useState<string | null>(null);
  const [callRx, setCallRx] = useState<string | null>(null);
  const [callsOn, setCallsOn] = useState(false);
  useEffect(() => { void fetch("/api/health/calls").then((r) => r.json()).then((h) => setCallsOn(!!h.enabled)).catch(() => {}); }, []);
  if (!db) return <Loading />;

  const confirmed = db.prescriptions.filter(isConfirmed);
  const attention = confirmed.filter((r) => r.followUp.status === "attention");
  const others = confirmed.filter((r) => r.followUp.status !== "attention");
  const patient = (id: string) => db.patients.find((p) => p.id === id)!;
  const active = sim ? confirmed.find((r) => r.id === sim) : undefined;

  return (
    <div className="space-y-8">
      <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
        <PhoneOff className="mt-0.5 h-5 w-5 shrink-0" />
        <p><strong>{callsOn ? "Simulation by default." : "Simulation only."}</strong> {callsOn ? "\u201cSimulate Follow-up\u201d places no call. \u201cPlace real call\u201d rings an allow-listed demo number via Twilio. " : "No calls, SMS or WhatsApp messages are placed. "}Use &ldquo;Simulate Follow-up&rdquo; to demo the patient check-in flow with synthetic data.</p>
      </div>

      <section>
        <SectionTitle eyebrow="Priority" title={<span className="flex items-center gap-2"><AlertTriangle className="h-5 w-5 text-red-600" /> Needs Attention</span>} />
        <AssistanceQueueList state={help.state} resolve={help.resolve} quietWhenEmpty={attention.length > 0} />
        {attention.length > 0 && <p className="mb-2 mt-4 text-xs font-medium uppercase tracking-wide text-muted">Simulated follow-ups (this browser only)</p>}
        {attention.length === 0 ? null : (
          <div className="space-y-3">
            {attention.map((r) => (
              <Card key={r.id} className="flex flex-wrap items-center gap-4 border-red-300 bg-red-50/50 p-4">
                <div className="grid h-11 w-11 place-items-center rounded-xl bg-red-100 text-red-700"><AlertTriangle className="h-5 w-5" /></div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-teal-950">{patient(r.patientId).name}</p>
                  <p className="text-sm text-red-800">Pressed 2 — needs attention · {r.followUp.at && fmtDateTime(r.followUp.at)}</p>
                </div>
                <Badge tone="red">Needs attention</Badge>
                <LinkButton href={`/rx/${r.id}`} variant="secondary" className="px-3 py-1.5 text-xs">View prescription</LinkButton>
                <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => actions.setFollowUp(r.id, "resolved")}>Mark reviewed</Button>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionTitle eyebrow="Confirmed prescriptions" title="Follow-up queue" />
        {others.length === 0 ? (
          <Empty icon={<BellRing className="h-6 w-6" />} title="No confirmed prescriptions" body="Confirm a prescription first; then you can simulate a follow-up." action={<LinkButton href="/new">New Prescription</LinkButton>} />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {others.map((r) => (
              <Card key={r.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Link href={`/rx/${r.id}`} className="font-semibold text-teal-950 hover:underline">{patient(r.patientId).name}</Link>
                    <p className="text-sm text-muted">Follow-up {r.draft.follow_up_days ? `after ${r.draft.follow_up_days} days` : "not specified"} · confirmed {fmtDateTime(r.confirmation!.at)}</p>
                  </div>
                  {r.followUp.status === "better" && <Badge tone="green"><Smile className="h-3.5 w-3.5" /> Feeling better</Badge>}
                  {r.followUp.status === "resolved" && <Badge tone="teal">Reviewed</Badge>}
                </div>
                <Button variant="secondary" className="mt-3 px-3 py-2 text-xs" onClick={() => setSim(r.id)}><BellRing className="h-3.5 w-3.5" /> Simulate Follow-up</Button>
                {callsOn && <Button variant="secondary" className="ml-2 mt-3 px-3 py-2 text-xs" onClick={() => setCallRx(r.id)}><Phone className="h-3.5 w-3.5" /> Place real call</Button>}
              </Card>
            ))}
          </div>
        )}
      </section>

      {callRx && confirmed.find((r) => r.id === callRx) && <RealCallDialog rx={confirmed.find((r) => r.id === callRx)!} patient={patient(confirmed.find((r) => r.id === callRx)!.patientId)} onClose={() => setCallRx(null)} />}
      {active && <SimDialog rx={active} patient={patient(active.patientId)} onClose={() => setSim(null)} />}
    </div>
  );
}

function SimDialog({ rx, patient, onClose }: { rx: Prescription; patient: Patient; onClose: () => void }) {
  const [answered, setAnswered] = useState<"better" | "attention" | null>(null);
  const choose = (s: "better" | "attention") => { actions.setFollowUp(rx.id, s); setAnswered(s); };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-teal-950/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Simulated follow-up" className="w-full max-w-sm overflow-hidden rounded-[2rem] border-8 border-slate-900 bg-teal-950 text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between bg-amber-300 px-4 py-1.5 text-xs font-bold text-amber-950">SIMULATION — NO CALL PLACED <button onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button></div>
        <div className="p-6 text-center">
          <p className="text-xs uppercase tracking-widest text-teal-300">Parchi follow-up (demo)</p>
          <p className="mt-1 font-display text-xl">{patient.name}</p>
          <p lang="hi" className="mt-5 rounded-2xl bg-white/10 p-4 text-left text-[15px] leading-relaxed">{FOLLOW_UP_PROMPT_HI(patient.name.split(" ")[0])}</p>
          {answered ? (
            <div className={`mt-6 rounded-2xl p-4 ${answered === "better" ? "bg-emerald-500/20 text-emerald-100" : "bg-red-500/25 text-red-100"}`}>
              {answered === "better" ? "Recorded: 1 — Feeling better." : "Recorded: 2 — Needs attention. Moved to the Needs Attention list."}
              <Button variant="secondary" className="mt-3 w-full" onClick={onClose}>Done</Button>
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-2 gap-3">
              <button onClick={() => choose("better")} className="rounded-2xl bg-emerald-500 p-4 font-semibold hover:bg-emerald-400"><span className="block text-3xl">1</span>Feeling better</button>
              <button onClick={() => choose("attention")} className="rounded-2xl bg-red-500 p-4 font-semibold hover:bg-red-400"><span className="block text-3xl">2</span>Needs attention</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
