"use client";

import { languageName } from "@/lib/languages";
import Link from "next/link";
import { useState } from "react";
import { Check, Mic, Pencil, UserPlus, Users } from "lucide-react";
import { CaregiversPanel } from "@/components/CaregiversPanel";
import { PatientForm, emptyPatient, patientErrors, toPatientDraft, type PatientDraft } from "@/components/PatientForm";
import { Badge, Button, Card, Empty, LinkButton, Loading, SectionTitle, fmtDateTime } from "@/components/ui";
import { actions, isConfirmed, useDB } from "@/lib/store";

export default function PatientsPage() {
  const db = useDB();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<PatientDraft>(emptyPatient());
  const [showErrors, setShowErrors] = useState(false);
  if (!db) return <Loading />;

  const open = (id: string | "new") => {
    setEditing(id);
    setShowErrors(false);
    const p = db.patients.find((x) => x.id === id);
    setForm(p ? toPatientDraft(p) : emptyPatient());
  };

  const save = () => {
    setShowErrors(true);
    if (Object.keys(patientErrors(form)).length) return;
    const existing = db.patients.find((x) => x.id === form.id);
    actions.savePatient({ id: form.id, name: form.name.trim(), age: Number(form.age), sex: form.sex, language: form.language, phone: form.phone.trim(), consent: existing?.consent ?? false, communicationConsent: form.communicationConsent });
    setEditing(null);
  };

  const editor = (
    <Card className="border-emerald-300 p-5">
      <PatientForm value={form} onChange={setForm} showErrors={showErrors} />
      <div className="mt-4 flex gap-2">
        <Button onClick={save}><Check className="h-4 w-4" /> Save patient</Button>
        <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
      </div>
    </Card>
  );

  return (
    <div className="space-y-6">
      <SectionTitle eyebrow="Synthetic records only" title="Patients" action={<Button onClick={() => open("new")}><UserPlus className="h-4 w-4" /> Add patient</Button>} />
      {editing === "new" && editor}
      {db.patients.length === 0 ? (
        <Empty icon={<Users className="h-6 w-6" />} title="No patients" body="Add a synthetic patient to begin." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {db.patients.map((p) =>
            editing === p.id ? <div key={p.id}>{editor}</div> : (
              <Card key={p.id} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-display text-lg font-semibold text-teal-950">{p.name}</p>
                    <p className="text-sm text-muted">{p.age ?? "—"} y · {p.sex} · {languageName(p.language)} · {p.phone || "no phone"}</p>
                  </div>
                  {p.seeded && <Badge>Seeded</Badge>}
                </div>
                <div className="mt-3 space-y-1">
                  {db.prescriptions.filter((r) => r.patientId === p.id).map((r) => (
                    <Link key={r.id} href={`/rx/${r.id}`} className="flex items-center justify-between rounded-lg px-2 py-1.5 text-sm hover:bg-ivory-deep">
                      <span className="truncate">{r.draft.medicines.map((m) => m.name).filter(Boolean).join(", ") || "Draft"} · {fmtDateTime(r.createdAt)}</span>
                      {isConfirmed(r) ? <Badge tone="green">Confirmed</Badge> : <Badge tone="amber">Pending</Badge>}
                    </Link>
                  ))}
                  {!db.prescriptions.some((r) => r.patientId === p.id) && <p className="px-2 text-sm text-muted">No prescriptions yet.</p>}
                </div>
                <CaregiversPanel patientId={p.id} />
                <div className="mt-4 flex gap-2">
                  <LinkButton href={`/new?patient=${p.id}`} className="px-3 py-2 text-xs"><Mic className="h-3.5 w-3.5" /> New prescription</LinkButton>
                  <Button variant="secondary" className="px-3 py-2 text-xs" onClick={() => open(p.id)}><Pencil className="h-3.5 w-3.5" /> Edit</Button>
                </div>
              </Card>
            ),
          )}
        </div>
      )}
    </div>
  );
}
