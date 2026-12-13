"use client";

import { useEffect, useState } from "react";
import { Loader2, Send } from "lucide-react";
import type { Patient, Prescription } from "@/lib/types";
import { currentRevision } from "@/lib/voice/patientAudio";
import { Badge, Button } from "./ui";

interface Health { provider?: "twilio" | "meta"; enabled: boolean; delivery: { status: string; voiceSent: boolean } | null }

const STATUS_LABEL: Record<string, string> = { sent: "Sent", delivered: "Delivered", read: "Read", failed: "Failed", voice_sent: "Voice note sent" };

/** Rendered only when the server reports WhatsApp sending enabled. Sends the stored confirmed revision (text + approved voice note). */
export function WhatsAppSend({ rx, patient }: { rx: Prescription; patient: Patient }) {
  const [health, setHealth] = useState<Health | null>(null);
  const [phone, setPhone] = useState(patient.phone ?? "");
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const revision = currentRevision(rx);

  const refresh = async () => {
    const h: Health | null = await fetch(`/api/health/whatsapp?rx=${encodeURIComponent(rx.id)}`).then((r) => r.json()).catch(() => null);
    setHealth(h);
    return h;
  };
  useEffect(() => { void refresh(); }, [rx.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll delivery status while a send is in flight (sent -> delivered -> read, then voice note after the button tap).
  const status = health?.delivery?.status;
  useEffect(() => {
    if (!status || status === "read" || status === "failed" || status === "voice_sent") return;
    const t = setInterval(() => void refresh(), 4000);
    return () => clearInterval(t);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!health?.enabled) return null;

  const send = async () => {
    if (!revision) return;
    setSending(true); setError(null);
    try {
      // Reference only: the server sends the stored latest confirmed revision (text and approved audio), never client text.
      const res = await fetch("/api/whatsapp/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prescriptionId: rx.id, to: phone, consent: true }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Send failed (HTTP ${res.status}).`);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mt-4 rounded-2xl border border-line bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm font-semibold text-teal-950">Send on WhatsApp ({health.provider === "twilio" ? "Twilio sandbox" : "test number"})</p>
        {status && <Badge tone={status === "failed" ? "red" : "teal"}>{STATUS_LABEL[status] ?? status}</Badge>}
      </div>
      <label className="mb-2 block text-sm">
        <span className="text-muted">Patient&apos;s WhatsApp number (must be on the pilot&apos;s approved list)</span>
        <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="+91…" className="mt-1 w-full rounded-xl border border-line px-3 py-2 text-sm" />
      </label>
      <label className="mb-3 flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>Patient agreed to receive this prescription on WhatsApp and can reply STOP to opt out.</span>
      </label>
      <Button variant="confirm" className="w-full" disabled={!consent || sending || !revision || !phone.trim()} onClick={send}>
        {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        {sending ? "Sending…" : "Send prescription on WhatsApp"}
      </Button>
      <p className="mt-2 text-xs text-muted">
        The patient script from the stored confirmed revision is sent as text{health.provider === "twilio" ? ", followed by the approved voice note if one was generated. The patient must have joined the Twilio sandbox first." : "; the approved voice note follows after the patient taps “Listen”."}{" "}
        Replies (1 = taken, 2 = help, STOP) are recorded. The message never includes the diagnosis.
      </p>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
    </div>
  );
}
