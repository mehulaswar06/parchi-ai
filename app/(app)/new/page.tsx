"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ChevronDown, Cloud, Languages, Loader2, Mic, PlayCircle, Sparkles, UserPlus, Wand2 } from "lucide-react";
import { MicButton } from "@/components/MicButton";
import { PatientForm, emptyPatient, patientErrors, toPatientDraft, type PatientDraft } from "@/components/PatientForm";
import { Badge, Button, Card, Loading, SectionTitle } from "@/components/ui";
import { fromExtraction } from "@/lib/ai/extraction";
import { parseTranscript, type ParseResult } from "@/lib/parser";
import { actions, useDB } from "@/lib/store";
import { SAMPLE_TRANSCRIPT } from "@/lib/types";
import { fmtSeconds, hasDevanagari, useVoiceInput, type TranscriptionMeta } from "@/lib/voice/useVoiceInput";

type Source = "sample" | "microphone" | "elevenlabs" | "wispr" | "typed";

const SOURCE_LABEL: Record<Source, { text: string; tone: "teal" | "green" | "neutral" }> = {
  sample: { text: "Sample — scripted, not speech recognition", tone: "teal" },
  elevenlabs: { text: "Voice transcription", tone: "green" },
  microphone: { text: "Voice transcription (browser)", tone: "green" },
  wispr: { text: "Wispr Flow dictation (typed into field)", tone: "green" },
  typed: { text: "Typed", tone: "neutral" },
};

function NewPrescription() {
  const db = useDB();
  const router = useRouter();
  const params = useSearchParams();
  const [selected, setSelected] = useState<string | "new">("new");
  const [form, setForm] = useState<PatientDraft>(emptyPatient());
  const [consent, setConsent] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [raw, setRaw] = useState("");
  const [edited, setEdited] = useState("");
  const [source, setSource] = useState<Source>("typed");
  const [typing, setTyping] = useState(false);
  const [recLang, setRecLang] = useState<"hi-IN" | "en-IN">("hi-IN");
  const [aiAvailable, setAiAvailable] = useState(false);
  const [aiModel, setAiModel] = useState<string | null>(null);
  const [useAi, setUseAi] = useState(true);
  const [busy, setBusy] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const typer = useRef<ReturnType<typeof setInterval> | null>(null);
  const transcriptRef = useRef<HTMLTextAreaElement>(null);
  const [stt, setStt] = useState<TranscriptionMeta | null>(null);
  const speech = useVoiceInput(recLang);
  const cloud = speech.provider === "elevenlabs";

  // Preselect patient from ?patient=
  useEffect(() => {
    if (!db) return;
    const id = params.get("patient");
    const p = id ? db.patients.find((x) => x.id === id) : undefined;
    if (p && selected === "new" && !form.name) { setSelected(p.id); setForm(toPatientDraft(p)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, params]);

  // Is server-side AI extraction available? (key + explicit flag on the server; never on by default)
  useEffect(() => {
    fetch("/api/extract").then((r) => r.json()).then((j) => { setAiAvailable(!!j.enabled); setAiModel(j.model ?? null); }).catch(() => setAiAvailable(false));
  }, []);

  useEffect(() => () => { if (typer.current) clearInterval(typer.current); }, []);

  if (!db) return <Loading />;

  const errs = patientErrors(form);
  const patientValid = Object.keys(errs).length === 0;

  const choose = (id: string | "new") => {
    setSelected(id);
    setConsent(false); // consent is per encounter
    const p = db.patients.find((x) => x.id === id);
    setForm(p ? toPatientDraft(p) : emptyPatient());
  };

  const toggleMic = () => {
    if (speech.listening) return speech.stop();
    if (speech.transcribing || !consent) return;
    speech.start((text, meta) => {
      setSource(cloud ? "elevenlabs" : "microphone");
      if (meta) setStt(meta);
      setRaw((r) => (r ? `${r} ${text}` : text));
      setEdited((e) => (e ? `${e} ${text}` : text));
    });
  };

  /* Wispr Flow has no web API: it is a desktop app that types into the focused field. So we focus the transcript box and let it dictate there. */
  const useWispr = () => {
    if (!consent) return;
    if (speech.listening) speech.stop();
    if (!raw) setSource("wispr");
    transcriptRef.current?.focus();
    transcriptRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  const playSample = () => {
    if (speech.listening) speech.stop();
    if (typer.current) clearInterval(typer.current);
    const words = SAMPLE_TRANSCRIPT.split(" ");
    let i = 0;
    setSource("sample");
    setStt(null);
    setRaw(SAMPLE_TRANSCRIPT);
    setEdited("");
    setTyping(true);
    typer.current = setInterval(() => {
      i++;
      setEdited(words.slice(0, i).join(" "));
      if (i >= words.length) { clearInterval(typer.current!); typer.current = null; setTyping(false); }
    }, 70);
  };

  const finishTyping = () => {
    if (typer.current) clearInterval(typer.current);
    typer.current = null;
    setTyping(false);
    setEdited(SAMPLE_TRANSCRIPT);
  };

  /**
   * Gemini is used when enabled and selected. If it fails, we STAY on this page with the transcript intact
   * and let the doctor choose: retry, or explicitly continue with the local parser. Never a silent fallback.
   */
  const generate = async (mode: "auto" | "local" = "auto") => {
    setShowErrors(true);
    setGenError(null);
    if (!patientValid || !edited.trim()) return;
    const tryAi = mode === "auto" && useAi && aiAvailable;
    setBusy(true);
    speech.stop();
    try {
      let result: ParseResult;
      let parser: "deterministic" | "ai" = "deterministic";
      let extraction: { provider: "gemini"; model: string; latencyMs: number; languages: string[] } | undefined;
      if (tryAi) {
        let j: { error?: string; extraction?: unknown; model?: string; latencyMs?: number } = {};
        try {
          const res = await fetch("/api/extract", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ transcript: edited }) });
          j = await res.json().catch(() => ({ error: `Unexpected response (HTTP ${res.status}).` }));
          if (!res.ok) throw new Error(j.error ?? `AI extraction failed (HTTP ${res.status}).`);
        } catch (e) {
          setAiError((e as Error).message || "Prescription preparation failed.");
          setBusy(false);
          return; // transcript preserved; nothing created
        }
        try {
          result = fromExtraction(j.extraction, edited, j.model ?? aiModel ?? "gemini");
        } catch {
          setAiError("The AI response failed validation. Nothing was extracted.");
          setBusy(false);
          return;
        }
        parser = "ai";
        const langs = (j.extraction as { detected_languages?: string[] })?.detected_languages ?? [];
        extraction = { provider: "gemini", model: j.model ?? aiModel ?? "gemini", latencyMs: j.latencyMs ?? 0, languages: langs };
      } else {
        result = parseTranscript(edited);
        if (mode === "local" && aiError) result.notes.unshift(`AI preparation failed (${aiError}). This draft was prepared offline from the transcript instead.`);
      }
      setAiError(null);
      const patient = actions.savePatient({
        id: selected === "new" ? undefined : selected,
        name: form.name.trim(), age: Number(form.age), sex: form.sex, language: form.language, phone: form.phone.trim(), consent, communicationConsent: form.communicationConsent,
      });
      const rx = actions.createPrescription({
        patientId: patient.id, source: source === "wispr" ? "typed" : source, parser, extraction,
        stt: source === "elevenlabs" && stt ? { provider: "elevenlabs", model: stt.model, languageCode: stt.languageCode, fallbackUsed: stt.fallbackUsed } : undefined,
        transcriptRaw: raw || edited, transcriptEdited: edited,
        draft: result.draft, unplaced: result.unplaced, parserNotes: result.notes,
      });
      router.push(`/rx/${rx.id}`);
    } catch (e) {
      setGenError(`Could not create the draft: ${(e as Error).message}`);
      setBusy(false);
    }
  };

  const micDisabled = !consent || !speech.ready || speech.supported === false || speech.transcribing;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700">New prescription</p>
        <h1 className="font-display text-3xl font-semibold text-teal-950">Patient &amp; dictation</h1>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.25fr]">
        {/* STEP 1 — PATIENT */}
        <Card className="p-5 sm:p-6">
          <SectionTitle eyebrow="Step 1" title="Patient" />
          <div className="mb-5 flex flex-wrap gap-2">
            {db.patients.map((p) => (
              <button key={p.id} type="button" onClick={() => choose(p.id)} className={`rounded-full border px-3 py-1.5 text-sm transition ${selected === p.id ? "border-teal-900 bg-teal-900 text-white" : "border-line bg-white text-teal-900 hover:border-emerald-500"}`}>
                {p.name.replace(" (Synthetic)", "")}
              </button>
            ))}
            <button type="button" onClick={() => choose("new")} className={`flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm ${selected === "new" ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-dashed border-line text-muted hover:border-emerald-500"}`}>
              <UserPlus className="h-3.5 w-3.5" /> New patient
            </button>
          </div>
          <PatientForm value={form} onChange={setForm} showErrors={showErrors} />
          <p className="mt-3 text-xs text-muted">Use synthetic details only. Never enter a real patient&apos;s name or number.</p>

          <label className={`mt-5 flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition ${consent ? "border-emerald-300 bg-emerald-50" : "border-amber-300 bg-amber-50"}`}>
            <input type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); if (!e.target.checked) speech.stop(); }} className="mt-0.5 h-5 w-5 accent-emerald-600" />
            <span>
              <span className="block font-semibold text-teal-950">Patient ne recording ke liye haan kaha</span>
              <span className="text-sm text-muted">The patient agreed to the doctor&apos;s dictation being transcribed for this visit. Required before the microphone turns on.</span>
            </span>
          </label>
        </Card>

        {/* STEP 2 — DICTATION */}
        <Card className="p-5 sm:p-6">
          <SectionTitle
            eyebrow="Step 2"
            title="Dictation"
            action={
              <div className="flex items-center gap-2">
                <span title={cloud ? "Cloud voice transcription" : "Your browser's speech recognition"} className="rounded-full border border-line bg-white px-2.5 py-1 text-xs font-semibold text-teal-900">
                  {speech.provider === null ? "…" : cloud ? "Voice transcription" : "Browser voice input"}
                </span>
                {cloud ? (
                  <span className="flex items-center gap-1 text-xs text-muted"><Languages className="h-3.5 w-3.5" /> Auto-detect language</span>
                ) : (
                  <select className="field w-auto py-1.5 text-sm" value={recLang} onChange={(e) => setRecLang(e.target.value as "hi-IN" | "en-IN")} aria-label="Recognition language" disabled={speech.listening}>
                    <option value="hi-IN">Hindi-English (hi-IN)</option>
                    <option value="en-IN">English (en-IN)</option>
                  </select>
                )}
              </div>
            }
          />

          <div className="flex flex-col items-center gap-2 rounded-2xl bg-ivory-deep/60 px-4 py-6">
            <MicButton listening={speech.listening} disabled={micDisabled} level={speech.level} onClick={toggleMic} />
            <p className="text-center text-sm font-medium text-teal-950" aria-live="polite">
              {!consent ? "Tick patient consent to enable the microphone"
                : speech.transcribing ? <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Transcribing…</span>
                : speech.supported === false ? "Live speech isn't supported in this browser — type below"
                : speech.listening ? (cloud ? `Recording ${fmtSeconds(speech.seconds ?? 0)} — tap to stop` : "Listening… tap to stop")
                : "Tap to dictate"}
            </p>
            {cloud && (
              <p className="flex max-w-md items-start gap-1.5 text-center text-xs text-muted">
                <Cloud className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>Cloud transcription is on: after you stop, the recording is sent to ElevenLabs to be transcribed. Parchi does not store audio. Use synthetic speech only.</span>
              </p>
            )}
            {speech.interim && <p className="max-w-md text-center text-sm italic text-muted">“{speech.interim}”</p>}
            <div className="my-1 flex w-full items-center gap-3 text-xs text-muted"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
            <Button variant="secondary" onClick={useWispr} disabled={!consent || typing} className="border-emerald-300 bg-emerald-50 text-emerald-800">
              <Mic className="h-5 w-5" /> Dictate with Wispr Flow
            </Button>
            <p className="text-center text-xs text-muted">Focuses the transcript box below. Start Wispr Flow with its hotkey and speak; it types into the box.</p>
            <Button variant="secondary" onClick={playSample} className="border-emerald-300 bg-emerald-50 text-emerald-800">
              <PlayCircle className="h-5 w-5" /> Play sample dictation
            </Button>
            <p className="text-center text-xs text-muted">Loads a scripted demo transcript. It is not live microphone input.</p>
          </div>

          {speech.error && (
            <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="flex-1">{speech.error}</span>
              <button className="text-xs font-semibold underline" onClick={speech.clearError}>Dismiss</button>
            </div>
          )}

          <div className="mt-5">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-sm font-medium">Transcript <span className="font-normal text-muted">(editable)</span></span>
              <div className="flex items-center gap-2">
                {edited && <Badge tone={SOURCE_LABEL[source].tone}>{SOURCE_LABEL[source].text}{raw && source !== "typed" && edited !== raw && !typing ? " · edited" : ""}</Badge>}
                {typing && <button className="text-xs font-semibold text-emerald-700 underline" onClick={finishTyping}>Skip animation</button>}
              </div>
            </div>
            <textarea
              ref={transcriptRef}
              className={`field min-h-40 font-medium leading-relaxed ${showErrors && !edited.trim() ? "field-missing" : ""}`}
              value={edited}
              readOnly={typing}
              onChange={(e) => { setEdited(e.target.value); if (!raw && source !== "wispr") setSource("typed"); }}
              placeholder="Dictate, or type here: e.g. “Bukhar teen din se… Paracetamol 650 din mein teen baar…”"
            />
            {source === "elevenlabs" && stt && (
              <p className="mt-1 text-xs text-muted">Verbatim transcription{stt.languageCode ? ` · detected language: ${stt.languageCode}` : ""}. Nothing was auto-corrected.</p>
            )}
            {hasDevanagari(edited) && (
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                This transcript contains Devanagari, which is kept exactly as transcribed. The local draft parser will pick up medicine names and strengths written in English letters, but not frequency, food timing, duration or follow-up written in Devanagari (e.g. &ldquo;तीन बार&rdquo;). Those fields will be left empty and must be completed manually. Romanised Hinglish (&ldquo;teen baar&rdquo;) is fully parsed.
              </p>
            )}
            {showErrors && !edited.trim() && <p className="mt-1 text-xs text-red-600">Add a transcript first — dictate, type, or load the sample.</p>}
            {raw && (
              <div className="mt-2">
                <button className="flex items-center gap-1 text-xs font-semibold text-muted" onClick={() => setShowRaw((s) => !s)}>
                  <ChevronDown className={`h-3.5 w-3.5 transition ${showRaw ? "rotate-180" : ""}`} /> Original capture (preserved, read-only)
                </button>
                {showRaw && <p className="mt-1 rounded-lg bg-ivory-deep p-3 text-sm text-muted">{raw}</p>}
              </div>
            )}
          </div>

          {aiAvailable && (
            <label className="mt-4 flex items-start gap-3 rounded-xl border border-line p-3 text-sm">
              <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-600" />
              <span><span className="flex items-center gap-1 font-semibold"><Sparkles className="h-4 w-4 text-emerald-600" /> Prepare prescription with AI</span><span className="text-muted">Understands Hindi, Marathi, English and mixed dictation. Sends this synthetic transcript (not patient details) to Google Gemini. If it fails, you&apos;ll be asked before continuing without AI.</span></span>
            </label>
          )}

          {aiError && (
            <div role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <p className="font-semibold">Prescription preparation did not succeed. No draft was created.</p>
              <p className="mt-1">{aiError}</p>
              <p className="mt-1 text-xs">Your transcript is unchanged above.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => generate("auto")} disabled={busy}>Try again</Button>
                <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => generate("local")} disabled={busy}>Continue without AI</Button>
              </div>
              {hasDevanagari(edited) && <p className="mt-2 text-xs">Note: without AI, Devanagari frequency, timing and duration cannot be read; those fields will need manual entry.</p>}
            </div>
          )}
          {genError && <p role="alert" className="mt-3 text-sm text-red-700">{genError}</p>}
          {showErrors && !patientValid && <p className="mt-3 text-sm text-red-700">Complete the patient details in Step 1.</p>}

          <Button onClick={() => generate("auto")} disabled={busy || typing || speech.transcribing || speech.listening} className="mt-5 w-full py-3.5 text-base">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Wand2 className="h-5 w-5" />}
            {busy ? "Structuring your dictation…" : "Generate draft"}
          </Button>
          <p className="mt-2 text-center text-xs text-muted">The draft is unverified until you review and confirm it.</p>
        </Card>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <NewPrescription />
    </Suspense>
  );
}
