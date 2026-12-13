"use client";

import { AlertTriangle, BadgeCheck, Calculator, CheckCircle2, ExternalLink, HelpCircle, Undo2, XCircle } from "lucide-react";
import { confirmCandidate, rejectCandidate, viewMatch } from "@/lib/medicines/draftMatch";
import type { MatchCandidate } from "@/lib/medicines/match";
import { calculateQuantity } from "@/lib/medicines/quantity";
import { actions } from "@/lib/store";
import type { DraftMedicine, Prescription } from "@/lib/types";
import { DOSAGE_FORMS, FORM_SOURCE_LABEL, resolveForm, setFormByDoctor } from "@/lib/medicines/form";
import { Badge } from "./ui";

/**
 * Catalogue verification + dose arithmetic for ONE draft medicine line.
 * Candidates are only suggestions; nothing is applied until the doctor clicks.
 */
export function MedicinePanel({ m, rx }: { m: DraftMedicine; rx: Prescription }) {
  const v = viewMatch(m);
  const q = calculateQuantity(m);
  const form = resolveForm(m, v.effective);
  const update = (fn: (x: DraftMedicine) => DraftMedicine) =>
    actions.editDraft(rx.id, (d) => ({ ...d, medicines: d.medicines.map((x) => (x.id === m.id ? fn(x) : x)) }));
  const dictated = m.match?.spokenName && m.match.spokenName !== m.name ? m.match.spokenName : null;

  if (!m.name) return null;
  return (
    <div className="grid gap-3 rounded-xl border border-line bg-ivory-deep/40 p-3 text-xs lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      {/* Identity */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold uppercase tracking-wide text-muted">Verification</span>
          <StatusBadge m={m} />
          {dictated && <span className="text-muted">Dictated as “{dictated}”</span>}
        </div>

        {m.nameVerified ? (
          <p className="text-amber-900">Identity not checked against the catalogue — the doctor verified the name as dictated.
            <button className="ml-2 font-semibold underline" onClick={() => update((x) => ({ ...x, nameVerified: false }))}>Undo</button></p>
        ) : v.decision === "confirmed" && v.effective ? (
          <Candidate c={v.effective} actions={<button className="inline-flex items-center gap-1 font-semibold text-muted hover:text-red-700" onClick={() => update((x) => rejectCandidate(x, v.effective!.key))}><Undo2 className="h-3.5 w-3.5" /> Reject match</button>} />
        ) : v.effective ? (
          <Candidate c={v.effective} actions={<>
            <button className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700" onClick={() => update((x) => confirmCandidate(x, v.effective!.key))}><CheckCircle2 className="h-3.5 w-3.5" /> Confirm match</button>
            <button className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-white px-2.5 py-1 font-semibold text-red-700 hover:bg-red-50" onClick={() => update((x) => rejectCandidate(x, v.effective!.key))}><XCircle className="h-3.5 w-3.5" /> Reject</button>
          </>} />
        ) : (
          <>
            <p className={v.result.status === "unknown" || v.decision === "rejected" ? "text-red-800" : "text-amber-900"}>
              {v.decision === "rejected" && v.result.candidates.length === 0 ? "Match rejected. Correct the name, or verify it as dictated." : v.result.message}
            </p>
            {v.result.strength.status === "conflict" && <p className="text-red-800">{v.result.strength.message}</p>}
            {v.result.candidates.map((c) => (
              <Candidate key={c.key} c={c} actions={c.key.startsWith("family:") ? null : (
                <button className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-white px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-50" onClick={() => update((x) => confirmCandidate(x, c.key))}>Use this match</button>
              )} />
            ))}
          </>
        )}

        {!m.nameVerified && !v.resolved && (
          <button className="rounded-full border border-line bg-white px-2.5 py-1 font-semibold text-teal-900 hover:border-amber-400" onClick={() => update((x) => ({ ...x, nameVerified: true }))}>
            Keep name as dictated — I verify
          </button>
        )}
        {v.effective && v.result.strength.status === "not_in_catalogue" && <p className="text-amber-900">{v.result.strength.message}</p>}
      </div>

      {/* Form, route, quantity */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold uppercase tracking-wide text-muted">Dosage form</span>
          {m.dosageForm ? (
            <>
              <strong className="text-sm text-teal-950">{m.dosageForm}</strong>
              <Badge tone={m.dosageFormSource === "verified_catalogue_inference" ? "teal" : m.dosageFormSource === "unresolved" ? "amber" : "neutral"}>{FORM_SOURCE_LABEL[m.dosageFormSource ?? "explicitly_dictated"]}</Badge>
              {form.evidence && m.dosageFormSource !== "doctor_selected" && <span className="text-muted">{form.evidence}</span>}
            </>
          ) : (
            <span className="font-semibold text-amber-900">Tablet, syrup or another form?</span>
          )}
          <select aria-label="Change dosage form" className="rounded-lg border border-line bg-white px-2 py-1" value="" onChange={(e) => e.target.value && update((x) => setFormByDoctor(x, e.target.value))}>
            <option value="">{m.dosageForm ? "Change…" : "Choose…"}</option>
            {DOSAGE_FORMS.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </div>
        {!m.dosageForm && form.options.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {form.options.slice(0, 4).map((o) => (
              <button key={o.form} className="rounded-full border border-emerald-300 bg-white px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-50" onClick={() => update((x) => setFormByDoctor(x, o.form))}>{o.label}</button>
            ))}
          </div>
        )}
        {form.conflict && <p className="text-red-800">{form.conflict}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {m.route && <span className="text-muted">Route (dictated): <strong className="text-teal-950">{m.route}</strong></span>}
        </div>
        <div className={`rounded-lg border px-2.5 py-2 ${q.status === "calculated" ? (q.splitReview ? "border-amber-300 bg-amber-50" : "border-emerald-200 bg-white") : "border-line bg-white"}`}>
          <p className="flex items-center gap-1.5 font-semibold uppercase tracking-wide text-muted"><Calculator className="h-3.5 w-3.5" /> Total course quantity</p>
          {q.status === "calculated" ? (
            <>
              <p className="mt-1 text-sm font-semibold text-teal-950">{q.totalLabel}</p>
              <p className="font-mono text-[11px] text-teal-900">{q.expression}</p>
              {q.notes.map((n) => <p key={n} className="mt-1 flex items-start gap-1 text-amber-900"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{n}</p>)}
            </>
          ) : (
            <p className="mt-1 text-muted">Not calculated — {q.message}</p>
          )}
          <p className="mt-1 text-[10px] text-muted">Arithmetic of the instructions above only. Parchi does not judge whether a dose is appropriate.</p>
        </div>
      </div>
    </div>
  );
}

function StatusBadge({ m }: { m: DraftMedicine }) {
  const v = viewMatch(m);
  if (m.nameVerified) return <Badge tone="amber">Verified as dictated (not catalogue-checked)</Badge>;
  if (v.decision === "confirmed" && v.effective) return <Badge tone="green"><BadgeCheck className="h-3.5 w-3.5" /> Catalogue match confirmed</Badge>;
  if (v.effective) return <Badge tone="teal">{v.effective.kind === "verified_brand" ? "Verified brand match" : "Exact generic match"} — confirm</Badge>;
  if (v.decision === "rejected") return <Badge tone="red">Match rejected</Badge>;
  if (v.result.status === "ambiguous") return <Badge tone="amber"><HelpCircle className="h-3.5 w-3.5" /> Ambiguous</Badge>;
  if (v.result.status === "needs_review") return <Badge tone="amber">Needs review</Badge>;
  return <Badge tone="red">Not in the catalogue, check it</Badge>;
}

function Candidate({ c, actions: act }: { c: MatchCandidate; actions: React.ReactNode }) {
  const src = c.sources[0];
  return (
    <div className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-line bg-white px-2.5 py-2">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-teal-950">{c.display}</p>
        <p className="text-teal-900">{c.ingredients}{c.strength ? ` · ${c.strength}` : " · strength not catalogued"}{c.form ? ` · ${c.form}` : ""}</p>
        {c.note && <p className="text-muted">{c.note}</p>}
        {src && (
          <a href={src.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-muted underline-offset-2 hover:underline">
            Source: {src.publisher} · {src.identifier}<ExternalLink className="h-3 w-3" />
          </a>
        )}
        {c.sources.length > 1 && <span className="ml-1 text-muted">(+{c.sources.length - 1} more)</span>}
      </div>
      {act && <div className="flex flex-wrap gap-1.5">{act}</div>}
    </div>
  );
}
