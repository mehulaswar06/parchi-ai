"use client";

import { Check, HelpCircle, X } from "lucide-react";
import { useState } from "react";
import { applyEditOperations, type OperationPreview } from "@/lib/edit/operations";
import { chooseOption, type UtteranceEdit } from "@/lib/edit/utterance";
import { actions } from "@/lib/store";
import type { Prescription } from "@/lib/types";
import { Button } from "./ui";

/**
 * Several edits from ONE utterance. Each is previewed against the CURRENT draft and applied or rejected on its own;
 * questions (add-vs-update, which of two similar medicines) are answered by picking an option, never guessed.
 */
export function UtteranceEdits({ rx, initial, onApplied, onDismiss }: { rx: Prescription; initial: UtteranceEdit[]; onApplied: () => void; onDismiss: () => void }) {
  const [edits, setEdits] = useState(initial);
  const [done, setDone] = useState<Record<string, "applied" | "rejected">>({});
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const open = edits.filter((e) => !done[e.key] && e.status !== "skipped" && e.status !== "error").length;

  const apply = (e: UtteranceEdit, preview: OperationPreview) => {
    const op = e.operation;
    if (!op || preview.status !== "ok") return;
    const isRemove = op.operation === "REMOVE_MEDICINE";
    if (isRemove && !confirmed[e.key]) return;
    const final = isRemove ? { ...op, confirmed: true } : op;
    const diff = preview.diffs[0];
    actions.editDraft(rx.id, (d) => applyEditOperations(d, [final]).draft, {
      medId: preview.medicineId, field: diff?.field ?? "medicine", before: diff?.before ?? (isRemove ? preview.medName : "—"),
      after: diff?.after ?? (isRemove ? "removed" : `added ${preview.medName}`), via: "voice/text correction",
    });
    setDone((s) => ({ ...s, [e.key]: "applied" }));
    onApplied();
  };

  return (
    <section aria-label="Edits from one utterance" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
      <p className="flex items-center gap-2 font-semibold text-teal-950"><HelpCircle className="h-4 w-4" /> {edits.length} change{edits.length > 1 ? "s" : ""} heard — apply or reject each one separately</p>
      <ul className="mt-2 space-y-2">
        {edits.map((e) => <Row key={e.key} e={e} rx={rx} state={done[e.key]} confirmed={!!confirmed[e.key]} onConfirm={(v) => setConfirmed((s) => ({ ...s, [e.key]: v }))}
          onChoose={(id) => setEdits((all) => all.map((x) => (x.key === e.key ? chooseOption(x, id) : x)))}
          onApply={(pv) => apply(e, pv)} onReject={() => setDone((s) => ({ ...s, [e.key]: "rejected" }))} />)}
      </ul>
      <p className="mt-2 text-xs text-muted">You will need to confirm the prescription again after any change.</p>
      <div className="mt-2"><Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={onDismiss}>{open ? "Dismiss remaining" : "Done"}</Button></div>
    </section>
  );
}

function Row({ e, rx, state, confirmed, onConfirm, onChoose, onApply, onReject }: { e: UtteranceEdit; rx: Prescription; state?: "applied" | "rejected"; confirmed: boolean; onConfirm: (v: boolean) => void; onChoose: (id: string) => void; onApply: (pv: OperationPreview) => void; onReject: () => void }) {
  const head = <p className="text-xs text-muted">{e.source === "gemini" && <span className="mr-1 font-semibold text-sky-800">AI-proposed, checked offline ·</span>}Doctor said: “{e.text}”</p>;
  if (state) return <li className="rounded-lg bg-white/70 p-2">{head}<p className={`mt-1 text-xs font-semibold ${state === "applied" ? "text-emerald-800" : "text-muted"}`}>{state === "applied" ? <><Check className="inline h-3 w-3" /> Applied</> : <><X className="inline h-3 w-3" /> Rejected — nothing changed</>}</p></li>;
  if (e.status === "skipped") return <li className="rounded-lg bg-white/70 p-2">{head}<p className="mt-1 text-xs text-muted">Skipped — nothing changed</p></li>;
  if (e.status === "error") return <li className="rounded-lg bg-white/70 p-2">{head}<p role="alert" className="mt-1 text-xs text-amber-900"><strong>Clarification needed — nothing changed.</strong> {e.error}</p></li>;
  if (e.status === "needs_choice") {
    return (
      <li className="rounded-lg border border-amber-300 bg-white p-2">
        {head}
        <p role="alert" className="mt-1 text-xs font-semibold text-amber-950">{e.question}</p>
        <div className="mt-1.5 flex flex-col items-start gap-1.5">
          {e.options.map((o) => <button key={o.id} className="rounded-full border border-emerald-300 bg-white px-2.5 py-1 text-left text-xs font-semibold text-emerald-800 hover:bg-emerald-50" onClick={() => onChoose(o.id)}>{o.label}</button>)}
        </div>
      </li>
    );
  }
  const preview = applyEditOperations(rx.draft, [e.operation!], { preview: true }).previews[0];
  const isRemove = e.operation!.operation === "REMOVE_MEDICINE";
  const isAdd = e.operation!.operation === "ADD_MEDICINE";
  return (
    <li className="rounded-lg border border-amber-200 bg-white p-2">
      {head}
      {preview.status !== "ok" ? <p role="alert" className="mt-1 text-xs text-red-800">{preview.message}</p> : (
        <div className="mt-1 text-xs">
          {isAdd ? <p className="font-semibold text-teal-950">Add a new medicine: {preview.medName}. It is a separate line; existing medicines are not changed.</p>
            : isRemove ? <p className="font-semibold text-red-900">Remove {preview.medName} from this prescription?</p>
            : <>
              <p className="font-semibold text-teal-950">{preview.medName} · {preview.diffs[0]?.label}</p>
              {preview.diffs.map((df) => <p key={df.field}><s className="text-red-700">{df.before}</s> → <strong className="text-emerald-800">{df.after}</strong></p>)}
            </>}
          {preview.quantity && <p className="mt-1 font-mono text-[11px] text-emerald-800">{preview.quantity.after.status === "calculated" ? `Updated: ${preview.quantity.after.expression}` : `Updated: not calculated — ${preview.quantity.after.message}`}</p>}
          {e.notice && <p className="mt-1 text-amber-900">{e.notice}</p>}
          {isRemove && <label className="mt-1 flex items-center gap-2 font-semibold text-red-900"><input type="checkbox" checked={confirmed} onChange={(ev) => onConfirm(ev.target.checked)} /> Yes, remove {preview.medName}. Other medicines stay as they are.</label>}
        </div>
      )}
      <div className="mt-1.5 flex gap-2">
        <Button className="px-3 py-1 text-xs" disabled={preview.status !== "ok" || (isRemove && !confirmed)} onClick={() => onApply(preview)}>{isAdd ? "Add medicine" : isRemove ? "Remove medicine" : "Apply change"}</Button>
        <Button variant="ghost" className="px-3 py-1 text-xs" onClick={onReject}>Reject</Button>
      </div>
    </li>
  );
}
