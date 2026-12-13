"use client";

import { useState } from "react";
import { CheckCircle2, ListChecks, Mic } from "lucide-react";
import { collectClarifications, countOpen, type ClarifyItem } from "@/lib/edits/clarify";
import { applyEditOperations, FIELD_LABELS, type EditableField } from "@/lib/edits/operations";
import { confirmCandidate } from "@/lib/medicines/draftMatch";
import { actions } from "@/lib/store";
import type { DraftState, Prescription } from "@/lib/types";
import { Badge, Button, Card } from "./ui";

/**
 * ONE place for every unresolved required field, grouped by medicine. Picking a value updates the draft immediately
 * through the shared edit-operation path (derived fields recomputed) and the question disappears — no regeneration.
 */
export function ClarificationPanel({ rx }: { rx: Prescription }) {
  const groups = collectClarifications(rx);
  const open = countOpen(groups);
  if (!open) {
    return (
      <Card className="flex items-center gap-2 border-emerald-200 bg-emerald-50/60 px-4 py-3 text-sm font-medium text-emerald-900">
        <CheckCircle2 className="h-4 w-4" /> Every required field is resolved.
      </Card>
    );
  }
  return (
    <Card className="overflow-hidden border-amber-300">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5">
        <span className="flex items-center gap-2 text-sm font-bold text-amber-900"><ListChecks className="h-4 w-4" /> Needs your input</span>
        <Badge tone="amber">{open} open {open === 1 ? "question" : "questions"}</Badge>
      </div>
      <div className="space-y-4 p-4">
        {groups.map((g) => (
          <section key={g.medId ?? "rx"} aria-label={`Open questions for ${g.title}`}>
            <p className="mb-2 font-display text-base font-semibold text-teal-950">{g.title}</p>
            <ul className="space-y-2">
              {g.items.map((item) => <ClarifyRow key={item.key} rx={rx} item={item} />)}
            </ul>
          </section>
        ))}
        <p className="flex items-start gap-1.5 text-xs text-muted"><Mic className="mt-0.5 h-3.5 w-3.5 shrink-0" /> You can also answer by voice in “Correct by voice or text”, e.g. “Paracetamol ek goli, din mein do baar, paanch din”.</p>
      </div>
    </Card>
  );
}

function ClarifyRow({ rx, item }: { rx: Prescription; item: ClarifyItem }) {
  const [manual, setManual] = useState("");
  const med = rx.draft.medicines.find((m) => m.id === item.medId) ?? null;

  /** Field answers go through the one edit-operation apply path (CLARIFY_FIELD). */
  const setField = (field: EditableField, value: string | number | null, after: string) => {
    if (!med) return;
    const before = String((med as unknown as Record<string, unknown>)[field] ?? "—");
    actions.editDraft(rx.id, (d: DraftState) => applyEditOperations(d, [{
      id: `clarify-${item.key}`, operation: "CLARIFY_FIELD", targetMedicineId: med.id, targetName: med.name, proposedMedicine: null,
      fieldChanges: [{ field, label: FIELD_LABELS[field], before, after, value }], sourceUtterance: "clarification panel", requiresClarification: false, clarificationQuestion: null, source: "local",
    }]).draft);
  };
  const choose = (value: string | number, label: string) => {
    if (!med) return;
    if (item.field === "identity") {
      actions.editDraft(rx.id, (d) => ({ ...d, medicines: d.medicines.map((m) => (m.id === med.id ? confirmCandidate(m, String(value)) : m)) }));
    } else if (item.field !== "other" && item.field !== "timing") {
      setField(item.field as EditableField, value, label);
    }
  };
  const submitManual = () => {
    const v = manual.trim();
    if (!v || !med) return;
    if (item.field === "duration_days") { const n = parseInt(v.replace(/\D/g, ""), 10); if (n > 0) setField("duration_days", n, `${n} days`); }
    else if (item.field === "identity") setField("name", v, v);
    else setField(item.field as EditableField, v, v);
    setManual("");
  };

  return (
    <li className="rounded-xl border border-line bg-white p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-teal-950">{item.label}</p>
        <p className="text-xs text-muted">Current: <span className="font-medium text-teal-900">{item.current}</span></p>
      </div>
      <p className="mt-0.5 text-xs text-muted">{item.provenance}</p>
      {item.messages.filter((m) => !m.includes(item.provenance)).slice(0, 2).map((m) => <p key={m} className="mt-0.5 text-xs text-amber-900">{m}</p>)}

      {item.choices.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {item.choices.slice(0, 12).map((c) => (
            <button key={String(c.value)} title={c.note} onClick={() => choose(c.value, c.label)}
              className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${c.kind === "candidate" || c.kind === "documented" ? "border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100" : "border-line bg-white text-teal-900 hover:border-emerald-400"}`}>
              {item.field === "identity" ? `Confirm: ${c.label}` : c.label}
            </button>
          ))}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {item.manual !== "none" && (
          <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); submitManual(); }}>
            <input className="field w-40 py-1.5 text-xs" inputMode={item.manual === "number" ? "numeric" : undefined} value={manual} onChange={(e) => setManual(e.target.value)}
              placeholder={item.field === "duration_days" ? "Days" : item.field === "identity" ? "Correct the name" : "Enter value"} aria-label={`Enter ${item.label.toLowerCase()} for ${med?.name ?? "medicine"}`} />
            <Button type="submit" variant="secondary" className="px-2.5 py-1 text-xs" disabled={!manual.trim()}>Set</Button>
          </form>
        )}
        {item.field === "identity" && med && !med.nameVerified && (
          <Button variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => actions.editDraft(rx.id, (d) => ({ ...d, medicines: d.medicines.map((m) => (m.id === med.id ? { ...m, nameVerified: true } : m)) }))}>
            Keep name as dictated — I verify
          </Button>
        )}
        {item.ackKeys.map((k) => (
          <Button key={k} variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => actions.acknowledge(rx.id, k)}>Acknowledge — this is intended</Button>
        ))}
        {item.voiceExample && <span className="text-[11px] text-muted">or say “{item.voiceExample}”</span>}
      </div>
    </li>
  );
}
