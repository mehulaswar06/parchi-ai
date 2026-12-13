"use client";

import { useCallback, useEffect, useState } from "react";
import { Trash2, UserPlus } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import type { CaregiverView } from "@/lib/caregivers";

const input = "field";

/** Doctor-only list of caregivers who may receive this patient's prescription (their number AND the patient's PIN are both required). */
export function CaregiversPanel({ patientId }: { patientId: string }) {
  const [items, setItems] = useState<CaregiverView[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", relationship: "", phone: "", consent: false });
  const [error, setError] = useState<string | null>(null);
  const base = `/api/patients/${encodeURIComponent(patientId)}/caregivers`;

  const load = useCallback(async () => {
    const r = await fetch(base, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) { setItems([]); setError(r?.status === 503 ? "Caregivers need the server database." : "Could not load caregivers."); return; }
    setItems(((await r.json()) as { caregivers: CaregiverView[] }).caregivers);
  }, [base]);
  useEffect(() => { void load(); }, [load]);

  const add = async () => {
    setError(null);
    const r = await fetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(form) }).catch(() => null);
    if (!r?.ok) { setError(((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? "Could not add the caregiver."); return; }
    setForm({ name: "", relationship: "", phone: "", consent: false });
    setAdding(false);
    await load();
  };
  const remove = async (id: string) => { await fetch(`${base}/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null); await load(); };

  return (
    <div className="mt-4 rounded-xl border border-line bg-ivory-deep/40 p-3 text-sm" aria-label="Caregivers">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold text-teal-950">Caregivers</p>
        {!adding && <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setAdding(true)}><UserPlus className="h-3.5 w-3.5" /> Add caregiver</Button>}
      </div>
      <p className="mt-1 text-xs text-muted">A caregiver can get the prescription on WhatsApp or a call only from their own number and with the patient&apos;s PIN.</p>
      {items === null ? <p className="mt-2 text-muted">Loading…</p> : items.length === 0 ? <p className="mt-2 text-muted">No caregivers registered.</p> : (
        <ul className="mt-2 space-y-1">
          {items.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-2 rounded-lg bg-white px-2 py-1.5">
              <span className="truncate">{c.name} · {c.relationship} · {c.phone} {c.consent && <Badge tone="green">Consent given</Badge>}</span>
              <button type="button" aria-label={`Remove ${c.name}`} className="text-red-700 hover:text-red-900" onClick={() => void remove(c.id)}><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <div className="mt-3 space-y-2">
          <input className={input} placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className={input} placeholder="Relationship (e.g. daughter)" value={form.relationship} onChange={(e) => setForm({ ...form, relationship: e.target.value })} />
          <input className={input} placeholder="Mobile number" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={form.consent} onChange={(e) => setForm({ ...form, consent: e.target.checked })} /> The patient agrees to this person receiving their prescription.</label>
          <div className="flex gap-2">
            <Button className="px-3 py-1.5 text-xs" disabled={!form.consent || !form.name.trim() || !form.relationship.trim() || !form.phone.trim()} onClick={() => void add()}>Save caregiver</Button>
            <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => { setAdding(false); setError(null); }}>Cancel</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
    </div>
  );
}
