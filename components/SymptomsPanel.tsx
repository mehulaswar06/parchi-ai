"use client";

import { Check, Plus, X } from "lucide-react";
import { evidenceResolves } from "@/lib/consultation";
import { uid } from "@/lib/parser";
import type { Consultation, DraftState, SymptomEntry } from "@/lib/types";

/**
 * Consultation symptoms: exactly what was said, with the quote it came from. Nothing here is a diagnosis.
 * Only symptoms the doctor confirms are part of what gets signed.
 */
export function SymptomsPanel({ draft, consultation, edit }: { draft: DraftState; consultation?: Consultation; edit: (fn: (d: DraftState) => void) => void }) {
  const list = draft.symptoms ?? [];
  const recordings = consultation?.recordings ?? [];
  const update = (id: string, fn: (s: SymptomEntry) => void) => edit((x) => { const s = x.symptoms?.find((y) => y.id === id); if (s) fn(s); });
  const proposed = list.filter((s) => s.status === "proposed").length;

  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">Symptoms (as said in the consultation)</span>
        {proposed > 0 && <button className="text-xs font-semibold text-emerald-700 underline" onClick={() => edit((x) => { x.symptoms?.forEach((s) => { if (s.text.trim()) s.status = "confirmed"; }); })}>Confirm all {proposed}</button>}
      </div>
      <div className="space-y-2">
        {list.map((s) => (
          <div key={s.id} className={`rounded-xl border p-3 ${s.status === "confirmed" ? "border-emerald-200 bg-emerald-50/50" : "border-amber-300 bg-amber-50"}`}>
            <div className="flex gap-2">
              <input className="field" aria-label="Symptom" value={s.text} placeholder="Symptom as said" onChange={(e) => update(s.id, (y) => { y.text = e.target.value; y.status = y.origin === "doctor" ? "confirmed" : "proposed"; })} />
              {s.status === "proposed"
                ? <button aria-label="Confirm symptom" title="Confirm" disabled={!s.text.trim()} className="rounded-lg px-2 text-emerald-700 hover:bg-emerald-100 disabled:opacity-40" onClick={() => update(s.id, (y) => { y.status = "confirmed"; })}><Check className="h-4 w-4" /></button>
                : <span className="grid place-items-center px-2 text-xs font-semibold text-emerald-700">Confirmed</span>}
              <button aria-label="Remove symptom" className="rounded-lg px-2 text-muted hover:text-red-600" onClick={() => edit((x) => { x.symptoms = x.symptoms?.filter((y) => y.id !== s.id); })}><X className="h-4 w-4" /></button>
            </div>
            {s.origin === "doctor" ? <p className="mt-1 text-xs text-muted">Added by the doctor.</p> : (
              <ul className="mt-1.5 space-y-0.5 text-xs text-muted">
                {s.evidence.map((e, i) => <li key={i}><span className="font-semibold capitalize text-teal-900">{e.speaker}:</span> &ldquo;{e.quote}&rdquo;</li>)}
                {s.extractedText && s.extractedText !== s.text && <li>Extracted as &ldquo;{s.extractedText}&rdquo;; edited by the doctor.</li>}
                {!evidenceResolves(s, recordings) && <li className="font-semibold text-red-700">The supporting quote could not be found in the saved recording. Check it before confirming.</li>}
              </ul>
            )}
          </div>
        ))}
        <button className="flex items-center gap-1 text-sm font-semibold text-emerald-700" onClick={() => edit((x) => { (x.symptoms ??= []).push({ id: uid(), text: "", status: "confirmed", origin: "doctor", recordingId: null, evidence: [] }); })}><Plus className="h-4 w-4" /> Add symptom</button>
        {!list.length && <p className="text-xs text-muted">No symptoms recorded. Symptoms are listed only if said in a consented consultation recording or entered by you. Parchi does not suggest or judge symptoms.</p>}
      </div>
    </div>
  );
}
