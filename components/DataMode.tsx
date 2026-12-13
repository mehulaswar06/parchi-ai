"use client";

import type { ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { dataMode, useDataState } from "@/lib/store";
import { Button, Card } from "./ui";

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
