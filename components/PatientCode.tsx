"use client";

import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";

/**
 * The patient's permanent 6-digit call code (one per patient, the same for every prescription). The patient enters it
 * on the phone call before the approved instructions play. Created on first view.
 */
export function PatientCode({ patientId, size = "sm" }: { patientId: string; size?: "sm" | "lg" }) {
  const [state, setState] = useState<{ code?: string; error?: string } | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/patients/${encodeURIComponent(patientId)}/code`, { cache: "no-store" })
      .then(async (r) => { const b = await r.json().catch(() => ({})); if (live) setState(r.ok && b.code ? { code: b.code } : { error: b.error ?? "Unavailable" }); })
      .catch(() => live && setState({ error: "Unavailable" }));
    return () => { live = false; };
  }, [patientId]);

  if (size === "lg") {
    return (
      <div role="status">
        <p className="text-xs font-semibold uppercase tracking-wide text-teal-900">Patient’s call code · same for all of this patient’s prescriptions</p>
        <p className="my-2 font-mono text-4xl font-bold tracking-[0.3em] text-teal-950">{state?.code ?? (state?.error ? "——————" : "······")}</p>
        <p className="text-sm text-teal-900">{state?.error ? `Call code unavailable: ${state.error}` : "The patient enters this code on the call to hear their approved instructions. It is always shown on the patient’s profile."}</p>
      </div>
    );
  }
  return (
    <p className="mt-2 inline-flex items-center gap-2 rounded-lg bg-teal-50 px-2.5 py-1 text-sm text-teal-900">
      <KeyRound className="h-3.5 w-3.5" aria-hidden />
      Call code{" "}
      <span className="font-mono text-base font-semibold tracking-[0.2em] text-teal-950">{state?.code ?? (state?.error ? "unavailable" : "······")}</span>
    </p>
  );
}
