"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, Sparkles, Users } from "lucide-react";
import { MicButton } from "./MicButton";
import { Badge, Button, Card, SectionTitle } from "./ui";
import { CONSENT_NOTICE, CONSENT_NOTICE_VERSION, CONSENT_SCOPE, ROLE_LABEL, newRecordingId, rolesProblem, speakerIds, validateSymptomExtraction, type ConsentInput } from "@/lib/consultation";
import { uid } from "@/lib/parser";
import { DEMO_DOCTOR, type ConsultationRecording, type SpeakerRole, type SymptomEntry } from "@/lib/types";
import { fmtSeconds, loadVoiceHealth, useRecorder } from "@/lib/voice/useVoiceInput";

export interface ConsultationState { recordings: ConsultationRecording[]; symptoms: SymptomEntry[] }
export const emptyConsultation = (): ConsultationState => ({ recordings: [], symptoms: [] });

const CONSULT_MAX_SECONDS = 180;

/**
 * Record the doctor-patient conversation with PER-RECORDING consent, show the diarized transcript, let the doctor say
 * who is who, then extract symptoms (proposed only). Audio is never stored; the consent record and transcript are.
 */
export function ConsultationCapture({ value, onChange }: { value: ConsultationState; onChange: (v: ConsultationState) => void }) {
  const rec = useRecorder(CONSULT_MAX_SECONDS);
  const [cloud, setCloud] = useState<boolean | null>(null);
  const [agreed, setAgreed] = useState(false); // consent for the NEXT recording only; cleared when it starts
  const [grantedBy, setGrantedBy] = useState<"patient" | "guardian">("patient");
  const latest = useRef(value); // the recorder callback fires after transcription; never write back a stale state
  latest.current = value;
  const [extracting, setExtracting] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { let live = true; loadVoiceHealth().then((h) => live && setCloud(h.elevenLabsEnabled)); return () => { live = false; }; }, []);

  const toggle = () => {
    if (rec.recording) return rec.stop();
    if (!agreed || rec.transcribing || !cloud) return;
    setError(null);
    setNotice(null);
    const consent: ConsentInput = { recordingId: newRecordingId(), grantedBy, grantedAt: new Date().toISOString(), noticeVersion: CONSENT_NOTICE_VERSION };
    setAgreed(false); // consent is per recording: the next recording needs its own
    const startedAt = consent.grantedAt;
    void rec.start((_text, meta) => {
      if (!meta.turns?.length) { setError("No speech was recognised in the recording."); return; }
      const recording: ConsultationRecording = {
        recordingId: consent.recordingId,
        consent: { recordingId: consent.recordingId, grantedBy: consent.grantedBy, scope: CONSENT_SCOPE, noticeVersion: consent.noticeVersion, grantedAt: consent.grantedAt, recordedBy: DEMO_DOCTOR.name },
        turns: meta.turns, roles: {}, durationSec: meta.durationSec ?? null, languageCode: meta.languageCode, model: meta.model, diarized: true, startedAt, audioStored: false,
      };
      onChange({ ...latest.current, recordings: [...latest.current.recordings, recording] });
    }, { diarize: { consent }, maxSeconds: CONSULT_MAX_SECONDS });
  };

  const setRole = (recordingId: string, speakerId: string, role: SpeakerRole) =>
    onChange({ ...value, recordings: value.recordings.map((r) => (r.recordingId === recordingId ? { ...r, roles: { ...r.roles, [speakerId]: role } } : r)) });

  const extract = async (r: ConsultationRecording) => {
    setError(null); setNotice(null); setExtracting(r.recordingId);
    try {
      const res = await fetch("/api/consultation/symptoms", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turns: r.turns.map((t) => ({ role: r.roles[t.speakerId], text: t.text })) }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `Symptom extraction failed (HTTP ${res.status}).`);
      const v = validateSymptomExtraction(j.extraction, r.turns, r.roles, r.recordingId, uid);
      const symptoms = [...value.symptoms.filter((s) => s.recordingId !== r.recordingId || s.origin !== "extracted"), ...v.symptoms];
      onChange({
        symptoms,
        recordings: value.recordings.map((x) => (x.recordingId === r.recordingId ? { ...x, symptomExtraction: { provider: "gemini", model: j.model ?? "gemini", latencyMs: j.latencyMs ?? 0, proposed: v.symptoms.length, discarded: v.discarded.length } } : x)),
      });
      setNotice([`${v.symptoms.length} symptom(s) proposed. You will review each one before signing.`, v.discarded.length && `Dropped (no supporting quote): ${v.discarded.join(" ")}`, v.denied.length && `Said to be absent (not listed): ${v.denied.join(", ")}.`].filter(Boolean).join(" "));
    } catch (e) {
      setError((e as Error).message || "Symptom extraction failed. You can add symptoms manually while reviewing.");
    } finally { setExtracting(null); }
  };

  const remove = (id: string) => onChange({ recordings: value.recordings.filter((r) => r.recordingId !== id), symptoms: value.symptoms.filter((s) => s.recordingId !== id) });

  return (
    <Card className="p-5 sm:p-6">
      <SectionTitle eyebrow="Optional" title="Record the consultation" action={<Badge tone="neutral">Symptoms only · no diagnosis</Badge>} />
      {cloud === false && <p className="rounded-xl border border-line bg-ivory-deep p-3 text-sm text-muted">Consultation recording needs cloud transcription (speaker separation), which is not enabled on this server. You can still add symptoms by hand when you review the draft.</p>}
      {cloud && (
        <>
          <label className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition ${agreed ? "border-emerald-300 bg-emerald-50" : "border-amber-300 bg-amber-50"}`}>
            <input type="checkbox" checked={agreed} disabled={rec.recording} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-5 w-5 accent-emerald-600" />
            <span className="text-sm">
              <span className="block font-semibold text-teal-950">Consent for THIS recording</span>
              <span className="text-muted">{CONSENT_NOTICE}</span>
              <span className="mt-2 flex items-center gap-2 text-xs text-teal-950">
                Given by
                <select className="field w-auto py-1 text-xs" value={grantedBy} onChange={(e) => setGrantedBy(e.target.value as "patient" | "guardian")} disabled={rec.recording}>
                  <option value="patient">the patient</option>
                  <option value="guardian">the patient&apos;s guardian</option>
                </select>
              </span>
            </span>
          </label>
          <div className="mt-4 flex flex-col items-center gap-2 rounded-2xl bg-ivory-deep/60 px-4 py-5">
            <MicButton listening={rec.recording} disabled={(!agreed && !rec.recording) || rec.transcribing} level={rec.level} onClick={toggle} label={rec.recording ? "Stop recording" : "Record consultation"} />
            <p className="text-center text-sm font-medium text-teal-950" aria-live="polite">
              {rec.transcribing ? <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Transcribing and separating speakers…</span>
                : rec.recording ? `Recording ${fmtSeconds(rec.seconds)} (max ${fmtSeconds(CONSULT_MAX_SECONDS)}) — tap to stop`
                : agreed ? "Tap to record" : "Tick this recording's consent to enable the microphone"}
            </p>
            <p className="max-w-md text-center text-xs text-muted">After you stop, the audio is sent to ElevenLabs to be transcribed. Parchi does not store audio. Use synthetic speech only.</p>
          </div>
        </>
      )}
      {(rec.error || error) && (
        <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span className="flex-1">{rec.error ?? error}</span></div>
      )}
      {notice && <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}

      {value.recordings.map((r, n) => {
        const problem = rolesProblem(r.turns, r.roles);
        const mine = value.symptoms.filter((s) => s.recordingId === r.recordingId);
        return (
          <div key={r.recordingId} className="mt-5 rounded-2xl border border-line p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm font-semibold text-teal-950"><Users className="h-4 w-4" /> Recording {n + 1}{r.durationSec ? ` · ${fmtSeconds(r.durationSec)}` : ""}</p>
              <button className="text-xs font-semibold text-red-700 underline" onClick={() => remove(r.recordingId)}>Discard recording</button>
            </div>
            <p className="mt-1 text-xs text-muted">Consent by {r.consent.grantedBy === "patient" ? "the patient" : "a guardian"} at {new Date(r.consent.grantedAt).toLocaleTimeString()} · notice {r.consent.noticeVersion}</p>
            <div className="mt-3 flex flex-wrap gap-3">
              {speakerIds(r.turns).map((id) => (
                <label key={id} className="text-xs text-muted">
                  {id.replace("speaker_", "Speaker ")}
                  <select className="field ml-2 w-auto py-1 text-xs" value={r.roles[id] ?? ""} onChange={(e) => setRole(r.recordingId, id, e.target.value as SpeakerRole)}>
                    <option value="" disabled>Who is this?</option>
                    {(Object.keys(ROLE_LABEL) as SpeakerRole[]).map((k) => <option key={k} value={k}>{ROLE_LABEL[k]}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <ol className="mt-3 max-h-64 space-y-1.5 overflow-auto text-sm">
              {r.turns.map((t, i) => (
                <li key={i} className="rounded-lg bg-ivory-deep/60 px-3 py-1.5"><span className="mr-2 text-xs font-semibold uppercase tracking-wide text-emerald-800">{r.roles[t.speakerId] ? ROLE_LABEL[r.roles[t.speakerId]] : t.speakerId.replace("speaker_", "Speaker ")}</span>{t.text}</li>
              ))}
            </ol>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Button variant="secondary" disabled={!!problem || extracting !== null} onClick={() => extract(r)} className="px-3 py-1.5 text-xs">
                {extracting === r.recordingId ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Extract symptoms
              </Button>
              <span className="text-xs text-muted">{problem ?? (mine.length ? `${mine.length} proposed symptom(s) — reviewed on the next screen.` : "Sends the conversation text (no names or numbers) to Gemini. Only what was said is listed.")}</span>
            </div>
          </div>
        );
      })}
    </Card>
  );
}
