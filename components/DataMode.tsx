"use client";

import type { ReactNode } from "react";
import { AlertTriangle, Cloud, Loader2, RefreshCw } from "lucide-react";
import { dataMode, useDataState } from "@/lib/store";
import { Button, Card } from "./ui";

/**
 * States where the data is kept. There is one shared database (product decision, 2026-12-13): no browser-only
 * mode and no access code. Synthetic records only.
 */
export function DataModeBar() {
  const s = useDataState();
  if (s.phase !== "ready") return null;
  return (
    <div className={`no-print border-b text-[12px] ${s.syncError ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50/70 text-emerald-900"}`}>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5">
        <span className="flex items-center gap-1.5 font-semibold"><Cloud className="h-3.5 w-3.5" aria-hidden /> Clinic workspace</span>
        <span>Shared workspace <code className="font-mono">{s.environment}</code> · the same data on every device</span>
        <span className="ml-auto flex items-center gap-3" aria-live="polite">
          {s.syncError ? (
            <span className="flex items-center gap-1 font-semibold"><AlertTriangle className="h-3.5 w-3.5" /> {s.syncError}</span>
          ) : s.saving > 0 ? (
            <span className="flex items-center gap-1"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…</span>
          ) : (
            <span>All changes saved</span>
          )}
          <button className="flex items-center gap-1 underline-offset-2 hover:underline" onClick={() => void dataMode.reload()}><RefreshCw className="h-3 w-3" /> Reload</button>
        </span>
      </div>
    </div>
  );
}

/** While the shared database cannot be reached, say so and offer Retry. Never falls back to browser-stored data. */
export function DataGate({ children }: { children: ReactNode }) {
  const s = useDataState();
  if (s.phase !== "unavailable") return <>{children}</>;
  return (
    <div className="mx-auto max-w-md py-10">
      <Card className="p-6" role="alert">
        <div className="mb-4 grid h-11 w-11 place-items-center rounded-xl bg-red-700 text-white"><AlertTriangle className="h-5 w-5" /></div>
        <h1 className="font-display text-2xl font-semibold text-teal-950">Clinic workspace unavailable</h1>
        <p className="mt-2 text-sm text-muted">{s.syncError ?? "The shared database could not be loaded."} Patients and prescriptions are kept only in the shared clinic workspace, so nothing can be shown until it is reachable. Use test patients only, never real patient details.</p>
        <Button className="mt-5 w-full" onClick={() => void dataMode.retry()}><RefreshCw className="h-4 w-4" /> Retry</Button>
      </Card>
    </div>
  );
}
