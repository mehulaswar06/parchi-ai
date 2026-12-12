"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle, Cloud, HardDrive, KeyRound, Loader2, LogOut, RefreshCw } from "lucide-react";
import { dataMode, useDataState } from "@/lib/store";
import { Button, Card } from "./ui";

/** Always states where the data is kept. Browser-local data is never described as shared or persistent across devices. */
export function DataModeBar() {
  const s = useDataState();
  if (s.phase === "detecting") return null;
  const cloud = s.mode === "cloud" && s.phase === "ready";
  return (
    <div className={`no-print border-b text-[12px] ${s.syncError ? "border-red-200 bg-red-50 text-red-800" : cloud ? "border-emerald-200 bg-emerald-50/70 text-emerald-900" : "border-line bg-white/60 text-muted"}`}>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5">
        {cloud ? (
          <>
            <span className="flex items-center gap-1.5 font-semibold"><Cloud className="h-3.5 w-3.5" aria-hidden /> Cloud demo data</span>
            <span>Firestore · synthetic environment <code className="font-mono">{s.environment}</code> · available to other signed-in sessions</span>
            <span className="ml-auto flex items-center gap-3" aria-live="polite">
              {s.syncError ? (
                <span className="flex items-center gap-1 font-semibold"><AlertTriangle className="h-3.5 w-3.5" /> {s.syncError}</span>
              ) : s.saving > 0 ? (
                <span className="flex items-center gap-1"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…</span>
              ) : (
                <span>All changes saved</span>
              )}
              <button className="flex items-center gap-1 underline-offset-2 hover:underline" onClick={() => void dataMode.reload()}><RefreshCw className="h-3 w-3" /> Reload</button>
              <button className="flex items-center gap-1 underline-offset-2 hover:underline" onClick={() => void dataMode.signOut()}><LogOut className="h-3 w-3" /> Lock</button>
            </span>
          </>
        ) : s.mode === "local" ? (
          <>
            <span className="flex items-center gap-1.5 font-semibold text-teal-950"><HardDrive className="h-3.5 w-3.5" aria-hidden /> Browser-only demo data</span>
            <span>Saved in this browser only — not shared with other devices or sessions.</span>
            {s.cloudAvailable && <button className="ml-auto font-semibold text-emerald-800 underline-offset-2 hover:underline" onClick={() => void dataMode.useCloud()}>Use cloud demo data</button>}
          </>
        ) : null}
      </div>
    </div>
  );
}

/** In cloud mode without a session, ask for the demo access code (or let the visitor continue browser-only). */
export function DataGate({ children }: { children: ReactNode }) {
  const s = useDataState();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (s.phase !== "locked") return <>{children}</>;

  const submit = async () => {
    if (!code.trim() || busy) return;
    setBusy(true); setError(null);
    const e = await dataMode.unlock(code.trim());
    setBusy(false);
    if (e) setError(e); else setCode("");
  };

  return (
    <div className="mx-auto max-w-md py-10">
      <Card className="p-6">
        <div className="mb-4 grid h-11 w-11 place-items-center rounded-xl bg-teal-900 text-white"><KeyRound className="h-5 w-5" /></div>
        <h1 className="font-display text-2xl font-semibold text-teal-950">Cloud demo data</h1>
        <p className="mt-2 text-sm text-muted">
          This server keeps a shared, <strong>synthetic-only</strong> demo environment in Firestore. Enter the demo access code to open it.
          Never enter real patient information.
        </p>
        <form className="mt-5 space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <input className="field" type="password" autoComplete="off" placeholder="Demo access code" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Demo access code" />
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <Button type="submit" className="w-full" disabled={!code.trim() || busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Cloud className="h-4 w-4" />} Open cloud demo data</Button>
        </form>
        <div className="mt-5 border-t border-line pt-4 text-sm">
          <button className="font-semibold text-teal-900 underline-offset-2 hover:underline" onClick={() => dataMode.useBrowserOnly()}>Continue with browser-only data instead</button>
          <p className="mt-1 text-xs text-muted">Stored only in this browser; not shared across devices.</p>
        </div>
      </Card>
    </div>
  );
}
