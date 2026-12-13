"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AlertOctagon, AlertTriangle, BadgeCheck, CheckCircle2, Keyboard, Loader2, Mic, Plus, ShieldCheck, Trash2, Undo2, X } from "lucide-react";
import { refreshMatch, viewMatch } from "@/lib/medicines/draftMatch";
import { applyForm } from "@/lib/medicines/form";
import { applyEditOperations, correctionToOperation, previewEditOperations, type EditOperation, type EditPreview } from "@/lib/edits/operations";
import { parseEditUtterance } from "@/lib/edits/parse";
import { collectClarifications } from "@/lib/edits/clarify";
import type { QuantityResult } from "@/lib/medicines/quantity";
import { correctionContext } from "@/lib/ai/correctionAi";
import { resolveAiOperations } from "@/lib/ai/editOpsAi";
import { parseCorrection, type CorrectionResult } from "@/lib/correction";
import { uid } from "@/lib/parser";
import { actions } from "@/lib/store";
import { confirmOnServer, type IssuedCode } from "@/lib/confirmClient";
import { DEMO_DOCTOR, SAMPLE_CORRECTION, type DraftMedicine, type DraftState, type Patient, type Prescription } from "@/lib/types";
import { fmtSeconds, hasDevanagari, useVoiceInput } from "@/lib/voice/useVoiceInput";
import { blockers, ingredientLabel, validateDraft, type Issue } from "@/lib/validate";
import { DOSE_PRESETS, FREQUENCIES, TIMINGS, frequencyByLabel } from "@/lib/vocab";
import { ClarificationPanel } from "./ClarificationPanel";
import { MedicinePanel } from "./MedicinePanel";
import { MicButton } from "./MicButton";
import { Badge, Button, Card, SectionTitle } from "./ui";

const RxCtx = createContext("");

type MedKey = keyof Pick<DraftMedicine, "name" | "strength" | "dose" | "frequency" | "timing" | "duration_days">;

export function ReviewEditor({ rx, patient, onIssued }: { rx: Prescription; patient: Patient; onIssued?: (c: IssuedCode | null, note?: string) => void }) {
  const issues = useMemo(() => validateDraft(rx), [rx]);
  const block = blockers(issues);
  const warnings = issues.filter((i) => i.level === "warning");
  const [reviewed, setReviewed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<{ message: string; issues: string[] } | null>(null);
  const d = rx.draft;

  const edit = (fn: (d: DraftState) => void) => {
    setReviewed(false);
    actions.editDraft(rx.id, (draft) => { fn(draft); return draft; });
  };

  const setMed = (id: string, key: MedKey, value: string | number | null) =>
    edit((draft) => {
      const m = draft.medicines.find((x) => x.id === id);
      if (!m) return;
      (m as unknown as Record<string, unknown>)[key] = value;
      m.clarify = m.clarify.filter((c) => c.field !== key);
      if (key === "strength") { m.notes = m.notes.filter((n) => !n.startsWith("Unit not spoken")); Object.assign(m, refreshMatch(m, { keepDecision: true })); }
      if (key === "dose") Object.assign(m, applyForm(m, viewMatch(m).effective));
      if (key === "name") {
        // A new name is re-matched deterministically; the originally dictated name is preserved in m.match.spokenName.
        Object.assign(m, refreshMatch({ ...m, nameVerified: false }));
        m.notes = m.notes.filter((n) => !n.startsWith("Not in the Parchi catalogue") && !n.startsWith("Not an exact catalogue match"));
      }
    });

  const fieldIssue = (medId: string, field: string) => issues.find((i) => i.medId === medId && i.field === field && i.level === "blocker");
  const pendingChanges = rx.changes.filter((c) => !c.seen);
  const changeFor = (medId: string, field: string) => [...pendingChanges].reverse().find((c) => c.medId === medId && c.field === field);

  const ack = (key: string) => {
    setReviewed(false);
    actions.acknowledge(rx.id, key);
  };

  const confirm = async () => {
    if (block.length || !reviewed || confirming) return;
    setConfirming(true);
    setConfirmError(null);
    const out = await confirmOnServer(rx, patient);
    if (out.kind === "rejected") { setConfirming(false); setConfirmError({ message: out.message, issues: out.issues }); return; }
    // Server saved (or is unavailable in keyless demo): the local approval rules then run.
    const r = await actions.confirm(rx.id);
    if (!r.ok) { setConfirming(false); setConfirmError({ message: r.message, issues: [] }); setReviewed(false); return; }
    onIssued?.(out.kind === "saved" ? out.issued : null, out.kind === "local-only" ? out.reason : undefined);
    setConfirming(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <RxCtx.Provider value={rx.id}>
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-6">
        <ClarificationPanel rx={rx} />
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-5 py-3">
            <span className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-amber-900">
              <AlertTriangle className="h-4 w-4" /> Unverified draft — doctor review required
            </span>
            <span className="flex items-center gap-2">
              <Badge tone={rx.parser === "ai" ? "teal" : "neutral"}>{rx.parser === "ai" ? "Prescription prepared" : "Prepared offline"}</Badge>
            </span>
          </div>

          <div className="space-y-6 p-5 sm:p-6">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Diagnosis / complaint (as dictated)</span>
              <input className="field font-medium" value={d.diagnosis ?? ""} placeholder="Not dictated — add if needed" onChange={(e) => edit((x) => { x.diagnosis = e.target.value || null; })} />
            </label>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="font-display text-2xl font-bold italic text-emerald-700">℞</span>
                <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => edit((x) => { x.medicines.push({ id: uid(), name: null, strength: null, dose: null, frequency: null, timing: null, duration_days: null, catalogId: null, nameVerified: false, spoken: "", clarify: [], notes: [] }); })}>
                  <Plus className="h-3.5 w-3.5" /> Add medicine
                </Button>
              </div>

              {d.medicines.length === 0 && <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-muted">No medicines in this draft.</p>}

              {/* Desktop table */}
              {d.medicines.length > 0 && (
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[760px] border-separate border-spacing-0 text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase tracking-wide text-muted">
                        {["Medicine", "Strength", "Units per dose", "Frequency", "Food timing", "Duration", ""].map((h) => <th key={h} className="border-b border-line px-2 pb-2 font-semibold">{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {d.medicines.map((m) => [
                        <tr key={m.id} className="align-top">
                          <td className="border-b border-line p-1.5"><NameCell m={m} issue={fieldIssue(m.id, "name")} onSet={(v) => setMed(m.id, "name", v)} rx={rx} /></td>
                          <td className="border-b border-line p-1.5"><TextCell value={m.strength} placeholder="e.g. 500 mg" issue={fieldIssue(m.id, "strength")} change={changeFor(m.id, "strength")} m={m} onSet={(v) => setMed(m.id, "strength", v)} /></td>
                          <td className="border-b border-line p-1.5"><DoseCell m={m} issue={fieldIssue(m.id, "dose")} change={changeFor(m.id, "dose")} onSet={(v) => setMed(m.id, "dose", v)} /></td>
                          <td className="border-b border-line p-1.5"><FrequencyCell m={m} issue={fieldIssue(m.id, "frequency")} change={changeFor(m.id, "frequency")} onSet={(v) => setMed(m.id, "frequency", v)} /></td>
                          <td className="border-b border-line p-1.5"><TimingCell m={m} issue={fieldIssue(m.id, "timing")} change={changeFor(m.id, "timing")} onSet={(v) => setMed(m.id, "timing", v)} /></td>
                          <td className="border-b border-line p-1.5"><DurationCell m={m} issue={fieldIssue(m.id, "duration_days")} change={changeFor(m.id, "duration_days")} onSet={(v) => setMed(m.id, "duration_days", v)} /></td>
                          <td className="border-b border-line p-1.5"><button aria-label={`Remove ${m.name ?? "medicine"}`} className="rounded-lg p-2 text-muted hover:bg-red-50 hover:text-red-600" onClick={() => edit((x) => { x.medicines = x.medicines.filter((y) => y.id !== m.id); })}><Trash2 className="h-4 w-4" /></button></td>
                        </tr>,
                        <tr key={`${m.id}-panel`}><td colSpan={7} className="border-b-2 border-line px-1.5 pb-3 pt-0"><MedicinePanel m={m} rx={rx} /></td></tr>,
                      ])}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Mobile cards */}
              <div className="space-y-3 md:hidden">
                {d.medicines.map((m, i) => (
                  <div key={m.id} className="space-y-3 rounded-2xl border border-line bg-white p-4">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-muted">#{i + 1}</span>
                      <button aria-label="Remove medicine" className="text-muted hover:text-red-600" onClick={() => edit((x) => { x.medicines = x.medicines.filter((y) => y.id !== m.id); })}><Trash2 className="h-4 w-4" /></button>
                    </div>
                    <NameCell m={m} issue={fieldIssue(m.id, "name")} onSet={(v) => setMed(m.id, "name", v)} rx={rx} />
                    <div className="grid grid-cols-2 gap-3">
                      <MobileField label="Strength"><TextCell value={m.strength} placeholder="e.g. 500 mg" issue={fieldIssue(m.id, "strength")} change={changeFor(m.id, "strength")} m={m} onSet={(v) => setMed(m.id, "strength", v)} /></MobileField>
                      <MobileField label="Duration"><DurationCell m={m} issue={fieldIssue(m.id, "duration_days")} change={changeFor(m.id, "duration_days")} onSet={(v) => setMed(m.id, "duration_days", v)} /></MobileField>
                    </div>
                    <MobileField label="Units per dose"><DoseCell m={m} issue={fieldIssue(m.id, "dose")} change={changeFor(m.id, "dose")} onSet={(v) => setMed(m.id, "dose", v)} /></MobileField>
                    <MobileField label="Frequency"><FrequencyCell m={m} issue={fieldIssue(m.id, "frequency")} change={changeFor(m.id, "frequency")} onSet={(v) => setMed(m.id, "frequency", v)} /></MobileField>
                    <MobileField label="Food timing"><TimingCell m={m} issue={fieldIssue(m.id, "timing")} change={changeFor(m.id, "timing")} onSet={(v) => setMed(m.id, "timing", v)} /></MobileField>
                    <MedicinePanel m={m} rx={rx} />
                  </div>
                ))}
              </div>

              <TimingChart medicines={d.medicines} />
            </div>

            <div className="grid gap-5 sm:grid-cols-[1fr_180px]">
              <div>
                <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Advice (as dictated)</span>
                <div className="space-y-2">
                  {d.advice.map((a, i) => (
                    <div key={i} className="flex gap-2">
                      <input className="field" value={a} onChange={(e) => edit((x) => { x.advice[i] = e.target.value; })} />
                      <button aria-label="Remove advice" className="rounded-lg px-2 text-muted hover:text-red-600" onClick={() => edit((x) => { x.advice.splice(i, 1); })}><X className="h-4 w-4" /></button>
                    </div>
                  ))}
                  <button className="flex items-center gap-1 text-sm font-semibold text-emerald-700" onClick={() => edit((x) => { x.advice.push(""); })}><Plus className="h-4 w-4" /> Add advice</button>
                </div>
              </div>
              <label>
                <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Follow-up after</span>
                <div className="flex items-center gap-2">
                  <input className="field" inputMode="numeric" value={d.follow_up_days ?? ""} placeholder="—" onChange={(e) => edit((x) => { const n = parseInt(e.target.value.replace(/\D/g, ""), 10); x.follow_up_days = Number.isFinite(n) && n > 0 ? n : null; })} />
                  <span className="text-sm text-muted">days</span>
                </div>
              </label>
            </div>
          </div>
        </Card>

        <TranscriptCard rx={rx} />
      </div>

      {/* Right column */}
      <div className="grid gap-5 self-start md:grid-cols-2 xl:sticky xl:top-24 xl:grid-cols-1">
        <IssuesPanel block={block} warnings={warnings} onAck={ack} />
        <CorrectionBox rx={rx} onApplied={() => setReviewed(false)} />
        {pendingChanges.length > 0 && (
          <Card className="p-4">
            <p className="mb-2 text-sm font-semibold text-teal-950">Changes since last confirmation</p>
            <ul className="space-y-1.5 text-sm">
              {pendingChanges.map((c) => (
                <li key={c.id} className="changed rounded-lg px-2 py-1">
                  {d.medicines.find((m) => m.id === c.medId)?.name ?? "Draft"} · {c.field.replace("_days", "")}: <s className="text-red-700">{c.before}</s> → <strong className="text-emerald-800">{c.after}</strong>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card className="p-5">
          {rx.reconfirmRequired && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">The draft was changed after review — check it again before confirming.</p>}
          <label className="mb-4 flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 accent-emerald-600" checked={reviewed} disabled={block.length > 0} onChange={(e) => setReviewed(e.target.checked)} />
            <span>I have checked every field against my dictation. This is my prescription.</span>
          </label>
          <Button variant="confirm" className="w-full py-4 text-base" disabled={block.length > 0 || !reviewed || confirming} onClick={confirm}>
            {confirming ? <Loader2 className="h-5 w-5 animate-spin" /> : <ShieldCheck className="h-5 w-5" />}
            Doctor Confirm &amp; Sign
          </Button>
          {confirmError && (
            <div role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
              <p className="font-semibold">{confirmError.message}</p>
              {confirmError.issues.length > 0 && <ul className="mt-1 list-disc pl-5">{confirmError.issues.map((i) => <li key={i}>{i}</li>)}</ul>}
            </div>
          )}
          <p className="mt-2 text-center text-xs text-muted">
            {block.length > 0 ? `${block.length} blocker(s) must be resolved first.` : !reviewed ? "Tick the review checkbox to enable." : `Signs as ${DEMO_DOCTOR.name}.`}
          </p>
          <p className="mt-2 text-center text-[11px] text-muted">Demo confirmation record — not a legally valid electronic signature.</p>
        </Card>
      </div>
    </div>
    </RxCtx.Provider>
  );
}

/* ---------- cells ---------- */

function MobileField({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted">{label}</span>{children}</div>;
}

function Before({ change }: { change?: { before: string } }) {
  if (!change) return null;
  return <span className="mt-1 block text-xs text-muted">was <s className="text-red-700">{change.before}</s></span>;
}

function Literal({ text, onAccept }: { text?: string; onAccept?: () => void }) {
  if (!text) return null;
  return (
    <span className="mt-1 block rounded-md bg-red-50 px-1.5 py-0.5 text-xs text-red-700">
      Doctor said: “{text}”
      {onAccept && <button className="ml-1 rounded border border-red-300 bg-white px-1 font-semibold" onClick={onAccept}>Value is correct</button>}
    </span>
  );
}

function Uncertain({ m, field }: { m: DraftMedicine; field: MedKey }) {
  const rxId = useContext(RxCtx);
  const c = m.clarify.find((x) => x.field === field);
  if (!c) return null;
  const v = m[field];
  return <Literal text={c.literal} onAccept={v !== null && v !== "" ? () => acceptUncertain(rxId, m.id, field) : undefined} />;
}

/** Uncertain-but-filled values (from AI) need an explicit doctor acknowledgement to clear the blocker. */
function acceptUncertain(rxId: string, medId: string, field: string) {
  actions.editDraft(rxId, (d) => { const m = d.medicines.find((x) => x.id === medId); if (m) m.clarify = m.clarify.filter((c) => c.field !== field); return d; });
}

function TextCell({ value, placeholder, issue, change, m, onSet }: { value: string | null; placeholder: string; issue?: Issue; change?: { before: string }; m: DraftMedicine; onSet: (v: string | null) => void }) {
  return (
    <div className={`min-w-20 ${change ? "changed rounded-xl p-1" : ""}`}>
      <input className={`field py-2 ${issue ? "field-missing" : ""}`} value={value ?? ""} placeholder={placeholder} onChange={(e) => onSet(e.target.value || null)} />
      <Uncertain m={m} field="strength" />
      <Before change={change} />
    </div>
  );
}

function NameCell({ m, issue, onSet }: { m: DraftMedicine; issue?: Issue; onSet: (v: string | null) => void; rx: Prescription }) {
  return (
    <div className="min-w-36">
      <input className={`field py-2 font-semibold ${issue ? "field-missing" : ""}`} value={m.name ?? ""} placeholder="Medicine name" onChange={(e) => onSet(e.target.value || null)} />
      {m.catalogId && ingredientLabel(m.catalogId) && <span className="mt-1 flex items-center gap-1 text-xs text-emerald-700"><BadgeCheck className="h-3.5 w-3.5" /> {ingredientLabel(m.catalogId)}</span>}
      <Uncertain m={m} field="name" />
    </div>
  );
}

function DoseCell({ m, issue, change, onSet }: { m: DraftMedicine; issue?: Issue; change?: { before: string }; onSet: (v: string | null) => void }) {
  return (
    <div className={`min-w-24 ${change ? "changed rounded-xl p-1" : ""}`}>
      <input className={`field py-2 ${issue ? "field-missing" : ""}`} value={m.dose ?? ""} placeholder="Not dictated" onChange={(e) => onSet(e.target.value || null)} />
      {!m.dose && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {DOSE_PRESETS.slice(0, 4).map((p) => (
            <button key={p} className="rounded-full border border-line bg-white px-2 py-0.5 text-xs hover:border-emerald-500" onClick={() => onSet(p)}>{p}</button>
          ))}
        </div>
      )}
      <Uncertain m={m} field="dose" />
      <Before change={change} />
    </div>
  );
}

function FrequencyCell({ m, issue, change, onSet }: { m: DraftMedicine; issue?: Issue; change?: { before: string }; onSet: (v: string | null) => void }) {
  const known = frequencyByLabel(m.frequency);
  const [custom, setCustom] = useState(!!m.frequency && !known);
  return (
    <div className={`min-w-44 ${change ? "changed rounded-xl p-1" : ""}`}>
      {custom ? (
        <div className="flex gap-1">
          <input className={`field py-2 ${issue ? "field-missing" : ""}`} value={m.frequency ?? ""} placeholder="e.g. Every 8 hours" onChange={(e) => onSet(e.target.value || null)} />
          <button className="rounded-lg px-1 text-muted" aria-label="Choose from list" onClick={() => { setCustom(false); onSet(null); }}><Undo2 className="h-4 w-4" /></button>
        </div>
      ) : (
        <select className={`field py-2 ${issue ? "field-missing" : ""}`} value={m.frequency ?? ""} onChange={(e) => (e.target.value === "__custom" ? (setCustom(true), onSet(null)) : onSet(e.target.value || null))}>
          <option value="">— choose —</option>
          {FREQUENCIES.map((f) => <option key={f.code} value={f.label}>{f.label}</option>)}
          <option value="__custom">Other (type)…</option>
        </select>
      )}
      <Uncertain m={m} field="frequency" />
      <Before change={change} />
    </div>
  );
}

function TimingCell({ m, issue, change, onSet }: { m: DraftMedicine; issue?: Issue; change?: { before: string }; onSet: (v: string | null) => void }) {
  return (
    <div className={`min-w-32 ${change ? "changed rounded-xl p-1" : ""}`}>
      <select className={`field py-2 ${issue ? "field-missing" : ""}`} value={m.timing ?? ""} onChange={(e) => onSet(e.target.value || null)}>
        <option value="">Not specified</option>
        {TIMINGS.map((t) => <option key={t.code} value={t.label}>{t.label}</option>)}
        {m.timing && !TIMINGS.some((t) => t.label === m.timing) && <option value={m.timing}>{m.timing}</option>}
      </select>
      <Uncertain m={m} field="timing" />
      <Before change={change} />
    </div>
  );
}

function DurationCell({ m, issue, change, onSet }: { m: DraftMedicine; issue?: Issue; change?: { before: string }; onSet: (v: number | null) => void }) {
  return (
    <div className={`w-20 ${change ? "changed rounded-xl p-1" : ""}`}>
      <div className="flex items-center gap-1">
        <input className={`field py-2 ${issue ? "field-missing" : ""}`} inputMode="numeric" value={m.duration_days ?? ""} placeholder="—" onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, ""), 10); onSet(Number.isFinite(n) && n > 0 ? n : null); }} />
        <span className="text-xs text-muted">d</span>
      </div>
      <Uncertain m={m} field="duration_days" />
      <Before change={change} />
    </div>
  );
}

/* ---------- timing visualisation (only for unambiguous standard frequencies) ---------- */

const SLOTS = [["morning", "Subah"], ["afternoon", "Dopahar"], ["evening", "Shaam"], ["night", "Raat"]] as const;

export function TimingChart({ medicines }: { medicines: DraftMedicine[] }) {
  const rows = medicines.filter((m) => m.name && frequencyByLabel(m.frequency)?.slots && !m.clarify.some((c) => c.field === "frequency"));
  if (!rows.length) return null;
  return (
    <div className="mt-5 rounded-2xl bg-ivory-deep/60 p-4">
      <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">Daily schedule <span className="font-normal normal-case">(shown only when the time of day was explicitly dictated, e.g. “subah-shaam”, “raat ko”)</span></p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr><th /> {SLOTS.map(([k, l]) => <th key={k} className="px-2 pb-2 text-center text-xs font-medium text-muted">{l}</th>)}</tr></thead>
          <tbody>
            {rows.map((m) => {
              const slots = frequencyByLabel(m.frequency)!.slots!;
              return (
                <tr key={m.id}>
                  <td className="py-1 pr-3 font-medium text-teal-950">{m.name}</td>
                  {SLOTS.map(([k]) => (
                    <td key={k} className="px-2 py-1 text-center">
                      <span className={`inline-block h-4 w-4 rounded-full ${slots.includes(k) ? "bg-emerald-500 ring-4 ring-emerald-500/15" : "bg-line"}`} aria-label={slots.includes(k) ? "dose" : "no dose"} />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------- side panels ---------- */

function IssuesPanel({ block, warnings, onAck }: { block: Issue[]; warnings: Issue[]; onAck: (k: string) => void }) {
  if (!block.length && !warnings.length)
    return (
      <Card className="flex items-center gap-3 border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-900">
        <CheckCircle2 className="h-5 w-5" /> No open blockers or warnings. Review and confirm.
      </Card>
    );
  return (
    <div className="space-y-3">
      {block.length > 0 && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4" role="region" aria-label="Blockers">
          <p className="mb-2 flex items-center gap-2 text-sm font-bold text-red-800"><AlertOctagon className="h-4 w-4" /> {block.length} blocker{block.length > 1 ? "s" : ""} — must be resolved</p>
          <ul className="space-y-1.5 text-sm text-red-900">
            {block.map((i) => (
              <li key={i.key} className="flex items-start justify-between gap-2">
                <span>• {i.message}</span>
                {i.ackable && <button className="shrink-0 rounded-md border border-red-300 bg-white px-2 py-0.5 text-xs font-semibold" onClick={() => onAck(i.key)}>Intended</button>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4" role="region" aria-label="Warnings">
          <p className="mb-2 flex items-center gap-2 text-sm font-bold text-amber-900"><AlertTriangle className="h-4 w-4" /> {warnings.length} item{warnings.length > 1 ? "s" : ""} to check</p>
          <ul className="space-y-1.5 text-sm text-amber-950">
            {warnings.map((i) => (
              <li key={i.key} className="flex items-start justify-between gap-2">
                <span>• {i.message}</span>
                {i.ackable && <button className="shrink-0 rounded-md border border-amber-300 bg-white px-2 py-0.5 text-xs font-semibold" onClick={() => onAck(i.key)}>OK</button>}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-amber-800">Parchi does not check doses, allergies, contraindications or interactions. Clinical judgement remains with the doctor.</p>
        </div>
      )}
    </div>
  );
}

/* AI availability for corrections: one health request per page load. */
let aiHealth: Promise<{ enabled: boolean; model: string }> | null = null;
const loadAiHealth = () =>
  (aiHealth ??= fetch("/api/health/ai", { cache: "no-store" }).then((r) => r.json()).catch(() => ({ enabled: false, model: "" })));

/**
 * Voice/text correction with preview. On a CONFIRMED prescription (`confirmed`), nothing changes until the doctor
 * applies the previewed edit; applying reopens it as a draft through the store (the approved revision stays unchanged
 * in history, its schedules/future doses are superseded, generated patient audio is discarded) and renewed
 * confirmation is required before any new PDF, audio, code or reminder.
 */
export function CorrectionBox({ rx, onApplied, confirmed = false }: { rx: Prescription; onApplied: () => void; confirmed?: boolean }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<CorrectionResult | null>(null);
  const said = useRef("");
  /** The interpreted correction as structured edit operations (previewed, then applied through the one apply path). */
  /**
   * Operations recognised deterministically: add/remove, several edits in one utterance, or an ambiguous target.
   * Each one is previewed and can be applied or skipped on its own. Single field corrections keep the existing path.
   */
  const [addRemove, setAddRemove] = useState<EditOperation[] | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const ops = useMemo(() => addRemove ? addRemove.filter((o) => !o.requiresClarification && !skipped.has(o.id)) : (result?.ok ? [correctionToOperation(result, said.current, rx.draft)] : []), [addRemove, skipped, result, rx.draft]);
  const preview = useMemo(() => (ops.length ? previewEditOperations(rx, ops) : null), [ops, rx]);
  const [interpreting, setInterpreting] = useState(false);
  const [ai, setAi] = useState<{ enabled: boolean; model: string } | null>(null);
  const speech = useVoiceInput("hi-IN");
  useEffect(() => { let live = true; loadAiHealth().then((h) => live && setAi(h)); return () => { live = false; }; }, []);
  // A preview is only valid for the draft it was computed against.
  useEffect(() => { setResult(null); setAddRemove(null); }, [rx.draft]);

  /** Gemini proposes; resolveAiCorrection validates against the current draft; the doctor approves. */
  const check = async (t = text) => {
    const utterance = t.trim();
    if (!utterance) return;
    said.current = utterance;
    // Medicines with open questions give an unnamed answer ("Ek goli, din mein do baar, paanch din") its context.
    const openFields = Object.fromEntries(collectClarifications(rx).flatMap((g) => (g.medId ? [[g.medId, g.items.map((i) => i.field)]] : [])));
    const local = parseEditUtterance(utterance, rx.draft, { openFields });
    const structural = local.length > 1 || local.some((o) => o.operation === "ADD_MEDICINE" || o.operation === "REMOVE_MEDICINE" || o.fieldChanges.length > 1
      || (o.requiresClarification && /^(More than one medicine|Which medicine are these details)/.test(o.clarificationQuestion ?? "")));
    const confident = structural && local.every((o) => !o.requiresClarification);
    setSkipped(new Set());
    setNotice(null);
    // Deterministic, fully-resolved multi-operation edits need no AI. Otherwise Gemini proposes (if enabled).
    const useLocal = (why: string | null) => {
      setAddRemove(structural ? local : null);
      if (structural) { setResult(null); setNotice(why); return; }
      const one = parseCorrection(utterance, rx.draft);
      setResult(why
        ? (one.ok ? { ...one, source: "local", notice: why } : { ok: false, source: "local", error: `${why} ${one.error}` })
        : { ...one, source: "local" });
    };
    if (confident || !ai?.enabled) { useLocal(null); return; }
    setInterpreting(true);
    setResult(null);
    setAddRemove(null);
    try {
      const res = await fetch("/api/correct", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ correction: utterance, draft: { ...correctionContext(rx.draft), open_questions: openFields } }) });
      const j = await res.json().catch(() => ({ error: `Unexpected response (HTTP ${res.status}).` }));
      if (res.ok) {
        // Gemini proposes; resolveAiOperations re-validates every operation against the current draft.
        const r = resolveAiOperations({ operations: j.operations }, rx.draft, utterance, j.model, openFields);
        if (r.single) setResult(r.single);
        else if (r.ops.length) setAddRemove(r.ops);
        else setResult({ ok: false, source: "gemini", error: r.error ?? "No change was found." });
      } else {
        // Gemini failed: only fall back to the deterministic local parser, and say so.
        useLocal(`AI unavailable (${j.error ?? "error"}). Interpreted offline instead — check carefully.`);
      }
    } catch {
      setResult({ ok: false, error: "Could not reach the server to interpret the correction." });
    } finally {
      setInterpreting(false);
    }
  };

  const apply = () => {
    if (!ops.length || ops.some((o) => o.requiresClarification)) return; // (multi-op: clarification ops are excluded from `ops`)
    const first = ops[0];
    const main = first.fieldChanges[0];
    const change = first.operation === "ADD_MEDICINE"
      ? { medId: null, field: "medicine", before: "—", after: `added ${first.proposedMedicine!.name}` }
      : first.operation === "REMOVE_MEDICINE"
        ? { medId: null, field: "medicine", before: first.targetName ?? "medicine", after: "removed" }
        : { medId: first.targetMedicineId, field: main.field, before: main.before, after: main.after };
    actions.editDraft(rx.id, (d) => applyEditOperations(d, ops).draft, { ...change, via: "voice/text correction" });
    setText("");
    setResult(null);
    setAddRemove(null);
    onApplied();
  };

  const busy = interpreting || speech.transcribing;
  return (
    <Card className="p-5">
      <SectionTitle eyebrow="Correct by voice or text" title={<span className="text-lg">Bolkar sudhaarein</span>} />
      <div className="flex items-start gap-2">
        <MicButton size="sm" listening={speech.listening} disabled={busy || !speech.ready || speech.supported === false} level={speech.level} label={speech.listening ? "Stop" : "Speak a correction"}
          onClick={() => (speech.listening ? speech.stop() : speech.start((t) => { setText(t); void check(t); speech.stop(); }))} />
        <div className="flex-1">
          <input className="field" value={text} placeholder="e.g. Azithromycin teen din nahi, paanch din" onChange={(e) => { setText(e.target.value); setResult(null); setAddRemove(null); }} onKeyDown={(e) => e.key === "Enter" && !busy && void check()} />
        </div>
      </div>
      <p className="mt-2 text-xs text-muted" aria-live="polite">
        {speech.transcribing ? <span className="inline-flex items-center gap-1"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Transcribing correction…</span>
          : interpreting ? <span className="inline-flex items-center gap-1"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Interpreting correction…</span>
          : speech.listening && speech.seconds !== null ? `Recording ${fmtSeconds(speech.seconds)} — tap to stop`
          : `Speak or type one change at a time${ai?.enabled ? " · AI-assisted" : ""}`}
      </p>
      {speech.error && <p className="mt-2 text-xs text-red-700">{speech.error}</p>}
      {ai && !ai.enabled && hasDevanagari(text) && <p className="mt-2 text-xs text-amber-800">Devanagari corrections are not understood by the local correction parser. Retype it in romanised form, e.g. “Azithromycin teen din nahi, paanch din”.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => void check()} disabled={!text.trim() || busy}><Keyboard className="h-3.5 w-3.5" /> Preview change</Button>
        <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => { setText(SAMPLE_CORRECTION); void check(SAMPLE_CORRECTION); }}><Mic className="h-3.5 w-3.5" /> Try sample correction</Button>
      </div>
      {addRemove && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
          {addRemove.length > 1 && <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{addRemove.length} separate changes — apply or skip each</p>}
          {addRemove.map((op) => (
            <div key={op.id} className={`mb-2 rounded-lg ${addRemove.length > 1 ? "border border-amber-200 bg-white/60 p-2" : ""} ${skipped.has(op.id) ? "opacity-50" : ""}`}>
              {addRemove.length > 1 && !op.requiresClarification && (
                <label className="mb-1 flex items-center gap-2 text-xs font-semibold text-teal-950">
                  <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={!skipped.has(op.id)} onChange={(e) => { const n = new Set(skipped); if (e.target.checked) n.delete(op.id); else n.add(op.id); setSkipped(n); }} />
                  Include this change
                </label>
              )}
              {(op.operation === "UPDATE_MEDICINE" || op.operation === "CLARIFY_FIELD") && op.fieldChanges.length > 0 && (
                <div>
                  <p className="font-semibold text-teal-950">{op.targetName} · {op.fieldChanges.map((f) => f.label).join(", ")}</p>
                  {op.fieldChanges.map((f) => <p key={f.field} className="text-xs"><span className="text-muted">{f.label}:</span> <s className="text-red-700">{f.before}</s> → <strong className="text-emerald-800">{f.after}</strong></p>)}
                </div>
              )}
              {op.operation === "ADD_MEDICINE" && op.proposedMedicine && (
                <p><span className="font-semibold text-emerald-800">Add new medicine:</span>{" "}
                  <strong className="text-teal-950">{op.proposedMedicine.name}</strong>
                  {[op.proposedMedicine.strength, op.proposedMedicine.dose, op.proposedMedicine.frequency, op.proposedMedicine.duration_days ? `${op.proposedMedicine.duration_days} days` : null].filter(Boolean).map((x) => ` · ${x}`).join("")}
                </p>
              )}
              {op.operation === "REMOVE_MEDICINE" && op.targetName && (
                <p><span className="font-semibold text-red-800">Remove medicine:</span> <strong className="text-teal-950">{op.targetName}</strong></p>
              )}
              {op.requiresClarification && <p className="mt-1 font-semibold text-red-800">{op.clarificationQuestion}</p>}
            </div>
          ))}
          {preview && <QuantityDelta preview={preview} />}
          {confirmed && <ReopenNotice />}
          {notice && <p className="mt-1 text-xs text-amber-900">{notice}</p>}
          <p className="mt-1 text-xs text-muted">{addRemove.some((o) => o.source === "gemini") ? "AI-interpreted, checked against the draft." : "Interpreted offline."} Only the changes shown are applied; other medicines are not changed. You will need to confirm the prescription again.</p>
          <div className="mt-2 flex gap-2">
            {ops.some((o) => o.operation === "REMOVE_MEDICINE") ? (
              <Button variant="danger" className="px-3 py-1.5 text-xs" disabled={!ops.length} onClick={apply}>{ops.length > 1 ? `Apply ${ops.length} changes (incl. removal)` : "Confirm removal"}</Button>
            ) : (
              <Button className="px-3 py-1.5 text-xs" disabled={!ops.length} onClick={apply}>{ops.length > 1 ? `Apply ${ops.length} changes` : ops[0]?.operation === "ADD_MEDICINE" ? "Add medicine" : "Apply change"}</Button>
            )}
            <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setAddRemove(null)}>Cancel</Button>
          </div>
        </div>
      )}
      {result && !result.ok && (
        <p role="alert" className={`mt-3 rounded-lg px-3 py-2 text-sm ${result.clarify ? "border border-amber-200 bg-amber-50 text-amber-900" : "bg-red-50 text-red-800"}`}>
          {result.clarify && <strong className="block">Clarification needed — nothing was changed</strong>}
          {result.error}
        </p>
      )}
      {result?.ok && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="font-semibold text-teal-950">{result.medName} · {result.fieldLabel}</p>
          <p className="mt-1"><s className="text-red-700">{result.before}</s> → <strong className="text-emerald-800">{result.after}</strong></p>
          {result.related?.map((rel) => (
            <p key={rel.field} className="mt-1 text-xs"><span className="font-semibold text-teal-950">Also {rel.fieldLabel.toLowerCase()}:</span> <s className="text-red-700">{rel.before}</s> → <strong className="text-emerald-800">{rel.after}</strong></p>
          ))}
          {preview && <QuantityDelta preview={preview} />}
          {ops.some((o) => o.requiresClarification) && <p className="mt-1 text-xs font-semibold text-red-800">{ops.find((o) => o.requiresClarification)!.clarificationQuestion}</p>}
          {result.evidence && <p className="mt-1 text-xs text-muted">Doctor said: “{result.evidence}”</p>}
          {result.notice && <p className="mt-1 text-xs text-amber-900">{result.notice}</p>}
          {confirmed && <ReopenNotice />}
          <p className="mt-1 text-xs text-muted">
            {result.source === "gemini" ? "AI-interpreted correction." : "Interpreted offline."} {result.related?.length ? "Only the fields shown will change." : "Only this field will change."} You will need to confirm again.
          </p>
          <div className="mt-2 flex gap-2">
            <Button className="px-3 py-1.5 text-xs" disabled={ops.some((o) => o.requiresClarification)} onClick={apply}>Apply change</Button>
            <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setResult(null)}>Cancel</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function ReopenNotice() {
  return (
    <p role="note" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-900">
      <strong>This prescription is confirmed.</strong> Applying reopens it as a draft: the confirmed revision stays unchanged in history,
      its pending reminders are superseded and patient audio is discarded. Confirm again to issue the updated prescription.
    </p>
  );
}

/** Course totals before/after the previewed operations, for every medicine they touch. */
function QuantityDelta({ preview }: { preview: EditPreview }) {
  const line = (q: QuantityResult | null) => (!q ? "—" : q.status === "calculated" ? q.expression : `not calculated — ${q.message}`);
  const rows = preview.medicines.filter((m) => m.status !== "changed" || JSON.stringify(m.quantityBefore) !== JSON.stringify(m.quantityAfter));
  if (!rows.length) return null;
  return (
    <div className="mt-2 space-y-1 rounded-lg bg-white/70 px-2 py-1.5 font-mono text-[11px]">
      {rows.map((m) => (
        <div key={m.id}>
          {preview.medicines.length > 1 && <p className="font-sans font-semibold text-teal-950">{m.name}</p>}
          <p className="text-red-700">Previous: {line(m.quantityBefore)}</p>
          <p className="text-emerald-800">Updated: {line(m.quantityAfter)}</p>
        </div>
      ))}
    </div>
  );
}

function TranscriptCard({ rx }: { rx: Prescription }) {
  return (
    <Card className="p-5">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Source dictation · {{ sample: "sample transcript (scripted, not speech recognition)", microphone: "browser speech recognition", elevenlabs: `ElevenLabs${rx.stt ? ` · ${rx.stt.model}${rx.stt.languageCode ? ` · ${rx.stt.languageCode}` : ""}` : ""}`, typed: "typed" }[rx.source]}</p>
      <p className="leading-relaxed text-teal-950">“{rx.transcriptEdited}”</p>
      {rx.transcriptRaw !== rx.transcriptEdited && (
        <details className="mt-3 text-sm text-muted">
          <summary className="cursor-pointer font-semibold">Original capture (before edits)</summary>
          <p className="mt-1">{rx.transcriptRaw}</p>
        </details>
      )}
      {rx.parserNotes.length > 0 && <ul className="mt-3 list-disc pl-5 text-xs text-muted">{rx.parserNotes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      <p className="mt-3 text-[11px] text-muted">No raw audio is stored — only this text.</p>
    </Card>
  );
}
