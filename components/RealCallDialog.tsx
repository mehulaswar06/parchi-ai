"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Phone, X } from "lucide-react";
import { actions } from "@/lib/store";
import type { Patient, Prescription } from "@/lib/types";
import { Button } from "./ui";

type Phase = "form" | "calling" | "answered" | "done" | "timeout" | "error";
const POLL_MS = 3000, GIVE_UP_MS = 190_000;

/** Places a REAL outbound call (Twilio) for this confirmed prescription. The server picks the number from the stored patient record; the browser sends only a reference. */
export function RealCallDialog({ rx, patient, onClose }: { rx: Prescription; patient: Patient; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>("form");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [assistance, setAssistance] = useState(false);
  const [heard, setHeard] = useState(false);
  const key = useRef<string | null>(null);
  const applied = useRef(false);

  useEffect(() => {
    if (phase !== "calling" && phase !== "answered") return;
    const started = Date.now();
    const t = setInterval(async () => {
      if (Date.now() - started > GIVE_UP_MS) { setPhase("timeout"); return; }
      const r = await fetch(`/api/calls/result?k=${encodeURIComponent(key.current ?? "")}`).then((x) => x.json()).catch(() => null);
      if (!r || r.error) return;
      if (r.stage === "confirmed" || r.stage === "done") {
        setAssistance(!!r.assistance); setHeard(!!r.playbackCompleted);
        if (r.assistance && !applied.current) { applied.current = true; actions.setFollowUp(rx.id, "attention"); }
        setPhase("done");
      } else if (r.stage === "no_response" || r.stage === "failed") { setPhase("timeout"); }
      else if (r.stage === "answered") setPhase("answered");
    }, POLL_MS);
    return () => clearInterval(t);
  }, [phase, rx.id]);

  const start = async () => {
    setError(null); setPhase("calling");
    try {
      const res = await fetch("/api/calls/start", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ prescriptionId: rx.id, consent: true }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Could not place the call (HTTP ${res.status}).`);
      key.current = body.key;
    } catch (e) { setError((e as Error).message); setPhase("error"); }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-teal-950/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Follow-up call" className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <p className="flex items-center gap-2 font-semibold text-teal-950"><Phone className="h-4 w-4" /> Call {patient.name.replace(/\s*\(synthetic\)\s*/i, "").split(" ")[0]}</p>
          <button onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <p className="text-sm text-muted">The call opens with a neutral greeting. Your approved instructions play only after the patient, or whoever answers for them, presses 1 and enters the patient's 6-digit call code (shown on their profile), spoken or typed. The approved audio is generated automatically if it does not exist yet.</p>

        {phase === "form" && (
          <div className="mt-4 space-y-3">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>The patient agreed to receive this follow-up call.</span>
            </label>
            <Button variant="confirm" className="w-full" disabled={!consent} onClick={start}><Phone className="h-4 w-4" /> Place call</Button>
          </div>
        )}
        {(phase === "calling" || phase === "answered") && (
          <p className="mt-5 flex items-center gap-2 rounded-2xl bg-teal-50 p-4 text-sm text-teal-900"><Loader2 className="h-4 w-4 animate-spin" />
            {phase === "calling" ? "Ringing… waiting for the patient to pick up." : "Picked up. Waiting for them to press 1."}</p>
        )}
        {phase === "done" && (
          <div className={`mt-5 rounded-2xl p-4 text-sm ${assistance ? "bg-red-50 text-red-900" : "bg-emerald-50 text-emerald-900"}`}>
            {assistance ? "The patient asked for help. They're now on the Needs attention list." : (heard ? "The patient entered their PIN and heard the full instructions." : "The patient entered their PIN. The instructions are still playing, or the call ended before they finished.")}
            <Button variant="secondary" className="mt-3 w-full" onClick={onClose}>Done</Button>
          </div>
        )}
        {phase === "timeout" && <p className="mt-5 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">Nobody answered or pressed a key, so nothing was played. <Button variant="secondary" className="mt-3 w-full" onClick={() => { setPhase("form"); applied.current = false; }}>Try again</Button></p>}
        {phase === "error" && <p className="mt-5 rounded-2xl bg-red-50 p-4 text-sm text-red-900">{error} <Button variant="secondary" className="mt-3 w-full" onClick={() => setPhase("form")}>Back</Button></p>}
      </div>
    </div>
  );
}
