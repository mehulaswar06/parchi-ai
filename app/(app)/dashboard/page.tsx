"use client";

import { languageName } from "@/lib/languages";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CheckCircle2, ClipboardList, Clock3, FileText, Mic, RotateCcw } from "lucide-react";
import { AssistanceQueueList } from "@/components/AssistanceQueue";
import { CourseFollowUpList } from "@/components/CourseFollowUps";
import { Badge, Button, Card, Empty, LinkButton, Loading, SectionTitle, fmtTime } from "@/components/ui";
import { actions, isConfirmed, isToday, useDataState, useDB } from "@/lib/store";
import { useAssistance } from "@/lib/useAssistance";
import { useFollowUps } from "@/lib/useFollowUps";
import { blockers, validateDraft } from "@/lib/validate";

export default function Dashboard() {
  const db = useDB();
  const data = useDataState();
  const help = useAssistance();
  const followUps = useFollowUps();
  if (!db) return <Loading />;

  const today = db.prescriptions.filter((r) => isToday(r.createdAt));
  const confirmed = today.filter(isConfirmed);
  const pending = db.prescriptions.filter((r) => !isConfirmed(r));
  const attention = db.prescriptions.filter((r) => r.followUp.status === "attention");
  const openHelp = help.state.kind === "ready" ? help.state.queue.open : 0; // real requests from Postgres
  const patient = (id: string) => db.patients.find((p) => p.id === id);

  const stats = [
    { label: "Today's prescriptions", value: today.length, icon: ClipboardList, tone: "text-teal-900 bg-teal-900/5" },
    { label: "Doctor-confirmed", value: confirmed.length, icon: CheckCircle2, tone: "text-emerald-700 bg-emerald-50" },
    { label: "Pending review", value: pending.length, icon: Clock3, tone: "text-amber-700 bg-amber-50" },
    { label: "Follow-ups needing attention", value: attention.length + openHelp, icon: AlertTriangle, tone: "text-red-700 bg-red-50" },
  ];

  return (
    <div className="space-y-8">
      {help.state.kind === "ready" && help.state.queue.open > 0 && (
        <section aria-label="Help requests">
          <SectionTitle eyebrow="Needs a reply" title={<span className="flex items-center gap-2"><AlertTriangle className="h-5 w-5 text-red-600" /> Help requests ({help.state.queue.open}{help.state.queue.urgentOpen ? `, ${help.state.queue.urgentOpen} urgent` : ""})</span>} />
          <AssistanceQueueList state={help.state} resolve={help.resolve} quietWhenEmpty />
        </section>
      )}
      {followUps.kind === "ready" && followUps.items.length > 0 && (
        <section aria-label="End-of-course follow-ups">
          <SectionTitle eyebrow="Course finished" title="End-of-course follow-ups" />
          <CourseFollowUpList state={followUps} />
        </section>
      )}
      <section className="relative overflow-hidden rounded-3xl bg-teal-900 px-6 py-8 text-white sm:px-10 sm:py-10">
        <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-emerald-400/20 blur-2xl" aria-hidden />
        <div className="absolute bottom-0 right-10 hidden text-[160px] font-display leading-none text-white/5 sm:block" aria-hidden>℞</div>
        <div className="relative max-w-2xl">
          <p className="text-sm font-medium text-emerald-200">Namaste, {`Dr. Demo`} · OPD session</p>
          <h1 className="font-display mt-2 text-3xl font-semibold leading-tight sm:text-4xl">Bolkar likho. Samajhkar lo.</h1>
          <p className="mt-3 text-teal-100">
            Dictate in Hindi-English. Parchi drafts the prescription, flags what is unclear, and waits for your confirmation before anything is printed or previewed for the patient.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <LinkButton href="/new" variant="confirm" className="px-6 py-3 text-base">
              <Mic className="h-5 w-5" /> New Prescription
            </LinkButton>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(({ label, value, icon: Icon, tone }) => (
          <Card key={label} className="p-4 sm:p-5">
            <div className={`mb-3 inline-flex rounded-xl p-2 ${tone}`}><Icon className="h-5 w-5" aria-hidden /></div>
            <p className="font-display text-3xl font-semibold text-teal-950">{value}</p>
            <p className="text-sm text-muted">{label}</p>
          </Card>
        ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <section>
          <SectionTitle eyebrow="Worklist" title="Prescriptions" />
          {db.prescriptions.length === 0 ? (
            <Empty icon={<FileText className="h-6 w-6" />} title="No prescriptions yet" body="Start a new prescription and try the sample dictation." action={<LinkButton href="/new">New Prescription</LinkButton>} />
          ) : (
            <div className="space-y-3">
              {db.prescriptions.map((rx) => {
                const p = patient(rx.patientId);
                const ok = isConfirmed(rx);
                const open = ok ? 0 : blockers(validateDraft(rx)).length;
                return (
                  <Link key={rx.id} href={`/rx/${rx.id}`} className="card group flex items-center gap-4 p-4 transition hover:border-emerald-400">
                    <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${ok ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                      {ok ? <CheckCircle2 className="h-5 w-5" /> : <Clock3 className="h-5 w-5" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-teal-950">{p?.name ?? "Unknown patient"}</p>
                      <p className="truncate text-sm text-muted">
                        {rx.draft.medicines.map((m) => m.name).filter(Boolean).join(", ") || "No medicines yet"} · {fmtTime(rx.createdAt)}
                      </p>
                    </div>
                    <div className="hidden flex-col items-end gap-1 sm:flex">
                      {ok ? <Badge tone="green">Confirmed</Badge> : <Badge tone="amber">Pending review</Badge>}
                      {!ok && open > 0 && <span className="text-xs text-red-600">{open} item(s) to resolve</span>}
                      {rx.followUp.status === "attention" && <Badge tone="red">Needs attention</Badge>}
                    </div>
                    <ArrowRight className="h-4 w-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-emerald-700" />
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        <aside className="space-y-6">
          <section>
            <SectionTitle eyebrow="Synthetic" title="Today's patients" action={<Link href="/patients" className="text-sm font-semibold text-emerald-700 hover:underline">All patients</Link>} />
            <div className="space-y-2">
              {db.patients.slice(0, 4).map((p) => (
                <Card key={p.id} className="flex items-center justify-between gap-3 p-3.5">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-teal-950">{p.name}</p>
                    <p className="text-xs text-muted">{p.age ?? "—"} y · {p.sex} · {languageName(p.language)}</p>
                  </div>
                  <LinkButton href={`/new?patient=${p.id}`} variant="secondary" className="shrink-0 px-3 py-1.5 text-xs">
                    <Mic className="h-3.5 w-3.5" /> Dictate
                  </LinkButton>
                </Card>
              ))}
            </div>
          </section>
          {attention.length > 0 && (
            <Card className="border-red-200 bg-red-50/60 p-4">
              <p className="flex items-center gap-2 font-semibold text-red-800"><AlertTriangle className="h-4 w-4" /> {attention.length} follow-up(s) need attention</p>
              <Link href="/followups" className="mt-2 inline-block text-sm font-semibold text-red-700 underline">Review follow-ups</Link>
            </Card>
          )}
          <Card className="p-4 text-sm text-muted">
            <p className="font-semibold text-teal-950">Demo data</p>
            <p className="mt-1">
              {data.mode === "cloud"
                ? "Stored in the shared synthetic cloud demo environment (Postgres). Reset restores the 3 seeded synthetic patients for every signed-in session."
                : "Everything is stored only in this browser. Reset to restore the 3 seeded synthetic patients."}
            </p>
            <Button variant="ghost" className="mt-2 -ml-2 px-2 py-1 text-xs" onClick={() => actions.resetDemo()}>
              <RotateCcw className="h-3.5 w-3.5" /> Reset demo data
            </Button>
          </Card>
        </aside>
      </div>
    </div>
  );
}
