"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AlertOctagon, AlertTriangle, BadgeCheck, CheckCircle2, Keyboard, Loader2, Mic, Plus, ShieldCheck, Trash2, Undo2, X } from "lucide-react";
import { refreshMatch, viewMatch } from "@/lib/medicines/draftMatch";
import { applyForm } from "@/lib/medicines/form";
import { parseCorrection, type CorrectionResult } from "@/lib/correction";
import { fetchAiOperations, interpretWithAi, OFFLINE_DISABLED_NOTICE } from "@/lib/edit/aiInterpret";
import { parseMultiFieldAnswer } from "@/lib/edit/answer";
import { parseMedicineEdit, type MedicineEditParse } from "@/lib/edit/medicineEdit";
import { applyEditOperations, correctionToOperation, previewEditOperations, type QuantityDiff } from "@/lib/edit/operations";
import { uid } from "@/lib/parser";
import { actions } from "@/lib/store";
import { confirmOnServer, type IssuedCode } from "@/lib/confirmClient";
import { DEMO_DOCTOR, SAMPLE_CORRECTION, type DraftMedicine, type DraftState, type Patient, type Prescription } from "@/lib/types";
import { fmtSeconds, hasDevanagari, useVoiceInput } from "@/lib/voice/useVoiceInput";
import { blockers, ingredientLabel, validateDraft, type Issue } from "@/lib/validate";
import { DOSE_PRESETS, FREQUENCIES, TIMINGS, frequencyByLabel } from "@/lib/vocab";
import { parseUtterance, needsMultiEditReview, type UtteranceEdit } from "@/lib/edit/utterance";
import { ClarificationPanel, panelIssueKeys } from "./ClarificationPanel";
import { MedicinePanel } from "./MedicinePanel";
import { MicButton } from "./MicButton";
import { SymptomsPanel } from "./SymptomsPanel";
import { RevisionChanges } from "./RevisionChanges";
import { UtteranceEdits } from "./UtteranceEdits";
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
  const covered = useMemo(() => panelIssueKeys(rx, issues), [rx, issues]);
  const [voiceAsk, setVoiceAsk] = useState<{ text: string; hint: string; n: number; medId: string; medName: string } | null>(null);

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

            <SymptomsPanel draft={d} consultation={rx.consultation} edit={edit} />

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
        <ClarificationPanel rx={rx} issues={issues} onResolved={() => setReviewed(false)} onVoice={(medId, med, label) => setVoiceAsk({ text: `${med} `, hint: `${med}: say the ${label.toLowerCase()} — or several open details at once`, n: (voiceAsk?.n ?? 0) + 1, medId, medName: med })} />
        <IssuesPanel block={block.filter((b) => !covered.has(b.key))} hidden={block.filter((b) => covered.has(b.key)).length} warnings={warnings} onAck={ack} />
        <CorrectionBox rx={rx} onApplied={() => setReviewed(false)} voiceAsk={voiceAsk} />
        <RevisionChanges rx={rx} />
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

function IssuesPanel({ block, warnings, hidden = 0, onAck }: { block: Issue[]; warnings: Issue[]; hidden?: number; onAck: (k: string) => void }) {
  if (!block.length && !warnings.length && hidden > 0) return null;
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

function CorrectionBox({ rx, onApplied, voiceAsk }: { rx: Prescription; onApplied: () => void; voiceAsk?: { text: string; hint: string; n: number; medId: string; medName: string } | null }) {
  const [target, setTarget] = useState<{ medId: string; medName: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [medEdit, setMedEdit] = useState<Extract<MedicineEditParse, { ok: true }> | null>(null);
  const [medEditError, setMedEditError] = useState<string | null>(null);
  const [removeConfirmed, setRemoveConfirmed] = useState(false);
  const [batch, setBatch] = useState<{ n: number; edits: UtteranceEdit[] } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!voiceAsk) return;
    setText(voiceAsk.text); setResult(null); setMedEdit(null); setBatch(null); setTarget({ medId: voiceAsk.medId, medName: voiceAsk.medName });
    inputRef.current?.focus();
  }, [voiceAsk]);
  const [result, setResult] = useState<CorrectionResult | null>(null);
  const [interpreting, setInterpreting] = useState(false);
  const [ai, setAi] = useState<{ enabled: boolean; model: string } | null>(null);
  const speech = useVoiceInput("hi-IN");
  useEffect(() => { let live = true; loadAiHealth().then((h) => live && setAi(h)); return () => { live = false; }; }, []);
  // A preview is only valid for the draft it was computed against.
  useEffect(() => { setResult(null); setMedEdit(null); setMedEditError(null); setRemoveConfirmed(false); }, [rx.draft]);

  /** Offline parser: the fallback when AI is disabled or fails, and always labelled as such. */
  const checkOffline = (said: string, why: string) => {
    setNotice(why);
    // Several edits in one utterance, or a question (add-vs-update, which of two similar medicines): previewed one by one.
    const edits = parseUtterance(said, rx.draft);
    if (needsMultiEditReview(edits)) { setResult(null); setBatch({ n: Date.now(), edits }); return; }
    // "Add Dolo 650" / "Paracetamol hata do" are read deterministically, then previewed.
    const me = parseMedicineEdit(said, rx.draft);
    if (me) {
      setResult(null);
      if (me.ok) setMedEdit(me); else setMedEditError(me.error);
      return;
    }
    setResult({ ...parseCorrection(said, rx.draft), source: "local" });
  };

  /**
   * Gemini proposes an ARRAY of edit operations; resolveAiOperations re-validates each against the current draft; the doctor approves
   * each one. Answering for one open medicine (target) is read deterministically as ONE multi-field edit for that medicine only.
   */
  const check = async (t = text) => {
    const said = t.trim();
    if (!said) return;
    setMedEdit(null); setMedEditError(null); setRemoveConfirmed(false); setBatch(null); setNotice(null);
    if (target) { setResult(parseMultiFieldAnswer(said, rx, target.medId)); return; }
    if (!ai?.enabled) { checkOffline(said, OFFLINE_DISABLED_NOTICE); return; }
    setInterpreting(true);
    setResult(null);
    try {
      const out = await interpretWithAi({ said, draft: rx.draft, aiEnabled: true, call: fetchAiOperations });
      if (out.ok) { setNotice(`AI-interpreted (${out.model}). Every change was re-checked against this draft; apply or reject each one.`); setBatch({ n: Date.now(), edits: out.edits }); }
      else checkOffline(said, out.notice);
    } finally {
      setInterpreting(false);
    }
  };

  const op = useMemo(() => (result?.ok ? correctionToOperation(result, text) : null), [result, text]);
  const preview = useMemo(() => (op ? previewEditOperations(rx.draft, [op])[0] : null), [op, rx.draft]);

  const apply = () => {
    if (!result?.ok || !op || preview?.status !== "ok") return;
    const primary = preview.diffs[0];
    actions.editDraft(
      rx.id,
      (d) => applyEditOperations(d, [op]).draft,
      { medId: result.medId, field: result.field, before: primary.before, after: primary.after, via: "voice/text correction" },
    );
    setText("");
    setResult(null);
    setTarget(null);
    onApplied();
  };

  const medPreview = useMemo(() => (medEdit ? applyEditOperations(rx.draft, [medEdit.operation], { preview: true }) : null), [medEdit, rx.draft]);
  const applyMedEdit = () => {
    if (!medEdit || medPreview?.previews[0]?.status !== "ok") return;
    const isRemove = medEdit.kind === "remove";
    if (isRemove && !removeConfirmed) return;
    const op = isRemove ? { ...medEdit.operation, confirmed: true } : medEdit.operation;
    actions.editDraft(
      rx.id,
      (d) => applyEditOperations(d, [op]).draft,
      { medId: isRemove ? medEdit.operation.targetMedicineId : medEdit.operation.proposedMedicine?.id ?? null, field: "medicine", before: isRemove ? medEdit.medName : "—", after: isRemove ? "removed" : `added ${medEdit.medName}`, via: "voice/text correction" },
    );
    setText(""); setMedEdit(null); setRemoveConfirmed(false);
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
          <input ref={inputRef} className="field" value={text} placeholder={voiceAsk?.hint && text === voiceAsk.text ? voiceAsk.hint : "e.g. Azithromycin teen din nahi, paanch din · Dolo 650 add karo · Paracetamol hata do"} onChange={(e) => { setText(e.target.value); setResult(null); setMedEdit(null); setMedEditError(null); setBatch(null); }} onKeyDown={(e) => e.key === "Enter" && !busy && void check()} />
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
      {target && <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-teal-950"><Badge tone="amber">Answering for {target.medName}</Badge> One answer can fill several open details of this medicine; other medicines are never changed. <button className="font-semibold underline" onClick={() => setTarget(null)}>Stop</button></p>}
      {notice && (batch || result || medEdit || medEditError) && <p role="status" className="mt-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs text-sky-900">{notice}</p>}
      {batch && <UtteranceEdits key={batch.n} rx={rx} initial={batch.edits} onApplied={onApplied} onDismiss={() => { setBatch(null); setText(""); }} />}
      {medEditError && <p role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"><strong className="block">Clarification needed — nothing was changed</strong>{medEditError}</p>}
      {medEdit && medPreview && <MedicineEditPreview draft={rx.draft} edit={medEdit} result={medPreview} confirmed={removeConfirmed} onConfirm={setRemoveConfirmed} onApply={applyMedEdit} onCancel={() => { setMedEdit(null); setRemoveConfirmed(false); }} />}
      {result && !result.ok && (
        <p role="alert" className={`mt-3 rounded-lg px-3 py-2 text-sm ${result.clarify ? "border border-amber-200 bg-amber-50 text-amber-900" : "bg-red-50 text-red-800"}`}>
          {result.clarify && <strong className="block">Clarification needed — nothing was changed</strong>}
          {result.error}
        </p>
      )}
      {result?.ok && preview && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
          {preview.status !== "ok" ? <p role="alert" className="text-red-800">{preview.message}</p> : (
            <>
              <p className="font-semibold text-teal-950">{preview.medName} · {preview.diffs[0].label}</p>
              <p className="mt-1"><s className="text-red-700">{preview.diffs[0].before}</s> → <strong className="text-emerald-800">{preview.diffs[0].after}</strong></p>
              {preview.diffs.slice(1).map((df) => (
                <p key={df.field} className="mt-1 text-xs"><span className="font-semibold text-teal-950">Also {df.label.toLowerCase()}:</span> <s className="text-red-700">{df.before}</s> → <strong className="text-emerald-800">{df.after}</strong></p>
              ))}
              <QuantityDelta quantity={preview.quantity} />
            </>
          )}
          {result.evidence && <p className="mt-1 text-xs text-muted">Doctor said: “{result.evidence}”</p>}
          {result.notice && <p className="mt-1 text-xs text-amber-900">{result.notice}</p>}
          <p className="mt-1 text-xs text-muted">
            {result.source === "gemini" ? "AI-interpreted correction." : "Interpreted offline."} {preview.diffs.length > 1 ? "Only the fields shown will change." : "Only this field will change."} You will need to confirm again.
          </p>
          <div className="mt-2 flex gap-2">
            <Button className="px-3 py-1.5 text-xs" onClick={apply} disabled={preview.status !== "ok"}>Apply change</Button>
            <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setResult(null)}>Cancel</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

/** Preview of an add / remove medicine edit. Removal additionally needs an explicit confirmation before it can be applied. */
function MedicineEditPreview({ draft, edit, result, confirmed, onConfirm, onApply, onCancel }: { draft: DraftState; edit: Extract<MedicineEditParse, { ok: true }>; result: ReturnType<typeof applyEditOperations>; confirmed: boolean; onConfirm: (v: boolean) => void; onApply: () => void; onCancel: () => void }) {
  const pv = result.previews[0];
  const isRemove = edit.kind === "remove";
  const added = !isRemove ? result.draft.medicines.find((m) => m.id === edit.operation.proposedMedicine?.id) : null;
  const open = added ? result.blockers.filter((b) => b.medId === added.id) : [];
  const gone = isRemove ? draft.medicines.find((m) => m.id === edit.operation.targetMedicineId) ?? null : null;
  return (
    <div className={`mt-3 rounded-xl border p-3 text-sm ${isRemove ? "border-red-200 bg-red-50" : "border-amber-200 bg-amber-50"}`}>
      {pv.status !== "ok" ? <p role="alert" className="text-red-800">{pv.message}</p> : isRemove ? (
        <>
          <p className="font-semibold text-red-900">Remove {pv.medName} from this prescription?</p>
          {gone && <p className="mt-1 text-xs text-red-900">{[gone.strength, gone.dose, gone.frequency, gone.duration_days ? `${gone.duration_days} days` : null].filter(Boolean).join(" · ") || "No other details"}</p>}
          <QuantityDelta quantity={pv.quantity} />
          <label className="mt-2 flex items-center gap-2 text-xs font-semibold text-red-900"><input type="checkbox" checked={confirmed} onChange={(e) => onConfirm(e.target.checked)} /> Yes, remove {pv.medName}. Other medicines stay as they are.</label>
        </>
      ) : (
        <>
          <p className="font-semibold text-teal-950">Add a new medicine: {pv.medName}</p>
          {added && <p className="mt-1 text-xs">{[added.strength, added.dose, added.frequency, added.duration_days ? `${added.duration_days} days` : null, added.dosageForm].filter(Boolean).join(" · ") || "Only the name was dictated"}</p>}
          <QuantityDelta quantity={pv.quantity} />
          {open.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-amber-900">{open.map((b) => <li key={b.key}>{b.message}</li>)}</ul>}
          <p className="mt-1 text-xs text-muted">It is added as a separate line; existing medicines are not changed. It needs your confirmation like any dictated medicine.</p>
        </>
      )}
      <p className="mt-1 text-xs text-muted">You will need to confirm the prescription again.</p>
      <div className="mt-2 flex gap-2">
        <Button className="px-3 py-1.5 text-xs" onClick={onApply} disabled={pv.status !== "ok" || (isRemove && !confirmed)}>{isRemove ? "Remove medicine" : "Add medicine"}</Button>
        <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

/** Shows how an approved-but-not-yet-applied correction changes the course total. */
function QuantityDelta({ quantity }: { quantity: QuantityDiff | null }) {
  if (!quantity) return null;
  const line = (q: QuantityDiff["before"]) => (q.status === "calculated" ? q.expression : `not calculated — ${q.message}`);
  return (
    <div className="mt-2 rounded-lg bg-white/70 px-2 py-1.5 font-mono text-[11px]">
      <p className="text-red-700">Previous: {line(quantity.before)}</p>
      <p className="text-emerald-800">Updated: {line(quantity.after)}</p>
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
