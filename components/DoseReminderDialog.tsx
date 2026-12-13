"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MessageCircle, Phone, X } from "lucide-react";
import type { DoseView } from "@/lib/activity";
import { Button, fmtDateTime } from "./ui";

type Phase = "form" | "calling" | "answered" | "done" | "timeout" | "error" | "sending" | "sent";
const POLL_MS = 3000, GIVE_UP_MS = 190_000;

/** "Call reminder now" for ONE dose event. The browser sends only the dose reference and the doctor's consent acknowledgement; the server picks the number and builds the spoken text. */
export function DoseReminderDialog({ dose, patientName, onClose, onFinished }: { dose: DoseView; patientName: string; onClose: () => void; onFinished: () => void }) {
  const [phase, setPhase] = useState<Phase>("form");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef<string | null>(null);

  useEffect(() => {
    if (phase !== "calling" && phase !== "answered") return;
    const started = Date.now();
    const t = setInterval(async () => {
      if (Date.now() - started > GIVE_UP_MS) { setPhase("timeout"); onFinished(); return; }
      const r = await fetch(`/api/calls/result?k=${encodeURIComponent(key.current ?? "")}`).then((x) => x.json()).catch(() => null);
      if (!r || r.error) return;
      // confirmed = pressed 1 on the greeting; the dose answer (1/2/3) follows, so keep polling until the call is done.
      if (r.stage === "done") { setPhase("done"); onFinished(); }
      else if (r.stage === "no_response" || r.stage === "failed") { setPhase("timeout"); onFinished(); }
      else if (r.stage === "answered" || r.stage === "confirmed") setPhase("answered");
    }, POLL_MS);
    return () => clearInterval(t);
  }, [phase, onFinished]);

  const start = async () => {
    setError(null); setPhase("calling");
    try {
      const res = await fetch("/api/calls/remind", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ doseEventId: dose.id, consent: true }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Could not place the call (HTTP ${res.status}).`);
      key.current = body.key;
    } catch (e) { setError((e as Error).message); setPhase("error"); }
  };

  // WhatsApp twin: sends a reminder with Taken / Not yet / Need help buttons; the tap updates the dose status below.
  const sendWhatsApp = async () => {
    setError(null); setPhase("sending");
    try {
      const res = await fetch("/api/whatsapp/remind", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ doseEventId: dose.id, consent: true }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Could not send the WhatsApp reminder (HTTP ${res.status}).`);
      setPhase("sent");
    } catch (e) { setError((e as Error).message); setPhase("error"); }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-teal-950/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Dose reminder call" className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <p className="flex items-center gap-2 font-semibold text-teal-950"><Phone className="h-4 w-4" /> Call reminder now</p>
          <button onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <p className="text-sm text-muted">{patientName} · {dose.medicine}{dose.dose ? ` ${dose.dose}` : ""}{dose.scheduledAt ? ` · due ${fmtDateTime(dose.scheduledAt)}` : ""}. The call opens with a neutral greeting; the medicine is named only after the patient presses 1.</p>

        {phase === "form" && (
          <div className="mt-4 space-y-3">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>The patient agreed to receive reminder calls and WhatsApp messages.</span>
            </label>
            <Button variant="confirm" className="w-full" disabled={!consent} onClick={start}><Phone className="h-4 w-4" /> Place call</Button>
            <Button variant="secondary" className="w-full" disabled={!consent} onClick={sendWhatsApp}><MessageCircle className="h-4 w-4" /> Send on WhatsApp</Button>
          </div>
        )}
        {(phase === "calling" || phase === "answered") && (
          <p className="mt-5 flex items-center gap-2 rounded-2xl bg-teal-50 p-4 text-sm text-teal-900"><Loader2 className="h-4 w-4 animate-spin" />
            {phase === "calling" ? "Ringing… waiting for the patient to pick up." : "Picked up. Waiting for the patient to respond."}</p>
        )}
        {phase === "done" && <div className="mt-5 rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900">The call finished. The dose status below shows what the patient reported.<Button variant="secondary" className="mt-3 w-full" onClick={onClose}>Done</Button></div>}
        {phase === "timeout" && <div className="mt-5 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">Nobody answered or pressed a key. The dose is still marked as open.<Button variant="secondary" className="mt-3 w-full" onClick={onClose}>Close</Button></div>}
        {phase === "sending" && <p className="mt-5 flex items-center gap-2 rounded-2xl bg-teal-50 p-4 text-sm text-teal-900"><Loader2 className="h-4 w-4 animate-spin" /> Sending the WhatsApp reminder…</p>}
        {phase === "sent" && <div className="mt-5 rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900">WhatsApp reminder sent. When the patient taps Taken, Not yet or Need help, the dose status below updates.<Button variant="secondary" className="mt-3 w-full" onClick={() => { onFinished(); onClose(); }}>Close</Button></div>}
        {phase === "error" && <div className="mt-5 rounded-2xl bg-red-50 p-4 text-sm text-red-900">{error}<Button variant="secondary" className="mt-3 w-full" onClick={() => setPhase("form")}>Back</Button></div>}
      </div>
    </div>
  );
}
