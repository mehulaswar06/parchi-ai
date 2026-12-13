"use client";

import { HelpCircle, Mic } from "lucide-react";
import { useState } from "react";
import { clarifiedIssueKeys, collectClarifications, resolveClarification, type ClarificationItem } from "@/lib/edit/clarifications";
import { actions } from "@/lib/store";
import type { Issue } from "@/lib/validate";
import type { Prescription } from "@/lib/types";
import { Badge, Button, Card } from "./ui";

/** Issue keys this panel owns, so the generic blocker list does not repeat them. */
export const panelIssueKeys = (rx: Prescription, issues: Issue[]) => clarifiedIssueKeys(collectClarifications(rx, issues));

/**
 * ONE panel for every unresolved required field, grouped by medicine. Derived from the current validation blockers, so a
 * resolved question disappears on the next render. Choosing a value edits the draft in place (no regeneration).
 */
export function ClarificationPanel({ rx, issues, onResolved, onVoice }: { rx: Prescription; issues: Issue[]; onResolved: () => void; onVoice: (medId: string, medName: string, label: string) => void }) {
  const groups = collectClarifications(rx, issues);
  if (!groups.length) return null;
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const resolve = (medId: string, it: ClarificationItem, value: string, label: string) => {
    actions.editDraft(rx.id, (d) => resolveClarification(d, medId, it.field, value), { medId, field: it.field, before: it.current ?? "—", after: label, via: "inline edit" });
    onResolved();
  };
  return (
    <section aria-label="Details to clarify" className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
      <p className="mb-3 flex items-center gap-2 text-sm font-bold text-amber-950"><HelpCircle className="h-4 w-4" /> {total} detail{total > 1 ? "s" : ""} to clarify · {groups.length} medicine{groups.length > 1 ? "s" : ""}</p>
      <div className="space-y-4">
        {groups.map((g) => (
          <div key={g.medId} className="rounded-xl border border-amber-200 bg-white p-3">
            <p className="mb-2 text-sm font-semibold text-teal-950">{g.medName}</p>
            <ul className="space-y-3">
              {g.items.map((it) => <Item key={it.key} it={it} onPick={(v, label) => resolve(g.medId, it, v, label)} onVoice={() => onVoice(g.medId, g.medName, it.label)} />)}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-amber-900">Only details that are required and not already established by the dictation or a verified product are asked. Parchi suggests; you decide.</p>
    </section>
  );
}

function Item({ it, onPick, onVoice }: { it: ClarificationItem; onPick: (v: string, label: string) => void; onVoice: () => void }) {
  const [manual, setManual] = useState("");
  return (
    <li className="text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold uppercase tracking-wide text-muted">{it.label}</span>
        <Badge tone="amber">{it.current ?? "not set"}</Badge>
        <span className="text-muted">{it.provenance}</span>
      </div>
      <p className="mt-1 text-amber-950">{it.message}</p>
      {it.suggestionLabel && <p className="mt-1 text-[11px] font-semibold text-amber-900">{it.suggestionLabel}{it.choices.length > 0 ? ". Lowest strength first; this is not a recommendation." : "."}</p>}
      {it.choices.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {it.choices.map((c) => (
            <button key={c.value} title={c.hint} className="rounded-full border border-emerald-300 bg-white px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-50" onClick={() => onPick(c.value, c.label)}>{c.label}</button>
          ))}
        </div>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {it.manual !== "none" && it.field !== "name" && it.field !== "dosageForm" && (
          <>
            <input aria-label={`Enter ${it.label.toLowerCase()}`} className="field max-w-44 py-1 text-xs" inputMode={it.manual === "number" ? "numeric" : undefined} placeholder={it.manual === "number" ? "days" : "type a value"} value={manual} onChange={(e) => setManual(e.target.value)} onKeyDown={(e) => e.key === "Enter" && manual.trim() && (onPick(manual.trim(), manual.trim()), setManual(""))} />
            <Button variant="secondary" className="px-2.5 py-1 text-xs" disabled={!manual.trim()} onClick={() => { onPick(manual.trim(), manual.trim()); setManual(""); }}>Set</Button>
          </>
        )}
        <button className="inline-flex items-center gap-1 font-semibold text-teal-900 underline" onClick={onVoice}><Mic className="h-3 w-3" /> Say it</button>
      </div>
    </li>
  );
}
