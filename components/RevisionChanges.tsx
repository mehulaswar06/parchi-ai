"use client";

import { baselineRevision, diffAgainstRevision } from "@/lib/data/revisionDiff";
import { useDB } from "@/lib/store";
import type { Prescription } from "@/lib/types";
import { Card } from "./ui";

/** Shown on a reopened (edited-after-confirmation) draft: what differs from the last approved revision. */
export function RevisionChanges({ rx }: { rx: Prescription }) {
  const db = useDB();
  if (!db || rx.status !== "draft" || !(rx.revision && rx.revision > 0)) return null;
  const base = baselineRevision(db.revisions.filter((r) => r.prescriptionId === rx.id));
  if (!base) return null;
  const diff = diffAgainstRevision(base, rx.draft);
  return (
    <Card className="p-4" role="region" aria-label={`Changes from approved revision ${base.revision}`}>
      <p className="mb-1 text-sm font-semibold text-teal-950">Proposed changes from approved revision {base.revision}</p>
      <p className="mb-2 text-xs text-muted">The approved revision stays on record unchanged. Its upcoming reminders and patient audio are withdrawn until you confirm again; new outputs are made only from the newly confirmed version.</p>
      {diff.unchanged ? <p className="text-sm text-muted">No differences yet.</p> : (
        <ul className="space-y-1.5 text-sm">
          {diff.medicines.map((c) => (
            <li key={c.medicineId} className="changed rounded-lg px-2 py-1">
              <strong>{c.kind === "added" ? "Added" : c.kind === "removed" ? "Removed" : "Changed"}: {c.name}</strong>
              {c.diffs.map((d) => <span key={d.field} className="block text-xs">{d.label}: <s className="text-red-700">{d.before}</s> → <strong className="text-emerald-800">{d.after}</strong></span>)}
              {c.quantity && <span className="block font-mono text-[11px]">Course total: <s className="text-red-700">{c.quantity.before}</s> → <strong className="text-emerald-800">{c.quantity.after}</strong></span>}
            </li>
          ))}
          {diff.other.map((d) => <li key={d.field} className="changed rounded-lg px-2 py-1 text-xs">{d.label}: <s className="text-red-700">{d.before}</s> → <strong className="text-emerald-800">{d.after}</strong></li>)}
        </ul>
      )}
    </Card>
  );
}
