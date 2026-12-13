"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronDown, Download, FileText, Loader2, MessageCircle, Pause, Play, Printer, RotateCcw, Sparkles, Square, Volume2, X } from "lucide-react";
import { buildPrescriptionPdf } from "@/lib/pdf";
import { buildPatientScript, type ScriptLine } from "@/lib/script";
import { LANGUAGE_CODES, pack } from "@/lib/languages";
import type { Language, Patient, Prescription } from "@/lib/types";
import { currentRevision, generatePatientAudio, getPatientAudio, purgePatientAudio, type PatientAudio } from "@/lib/voice/patientAudio";
import { actions } from "@/lib/store";
import { Badge, Button, Card, SectionTitle } from "./ui";
import { WhatsAppSend } from "./WhatsAppSend";

/** Rendered ONLY for prescriptions whose confirmation fingerprint matches current content. */
export function ConfirmedOutputs({ rx, patient }: { rx: Prescription; patient: Patient }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <PdfPanel rx={rx} patient={patient} />
      <AudioPanel rx={rx} patient={patient} />
    </div>
  );
}

function PdfPanel({ rx, patient }: { rx: Prescription; patient: Patient }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let revoked: string | null = null;
    let cancelled = false;
    setUrl(null);
    setError(null);
    buildPrescriptionPdf(rx, patient)
      .then((blob) => { if (cancelled) return; revoked = URL.createObjectURL(blob); setUrl(revoked); })
      .catch((e) => !cancelled && setError(`PDF generation failed: ${(e as Error).message}`));
    return () => { cancelled = true; if (revoked) URL.revokeObjectURL(revoked); };
  }, [rx, patient]);

  const fileName = `parchi-SAMPLE-${patient.name.split(" ")[0].toLowerCase()}-${rx.id}.pdf`;

  return (
    <Card className="p-5 sm:p-6">
      <SectionTitle eyebrow="Printable" title="A5 prescription PDF" action={<Badge tone="red">SAMPLE</Badge>} />
      <div className="relative aspect-[148/210] w-full overflow-hidden rounded-xl border border-line bg-ivory-deep">
        {url ? (
          <iframe src={`${url}#toolbar=0&view=FitH`} title="Prescription PDF preview" className="h-full w-full" />
        ) : error ? (
          <div className="grid h-full place-items-center p-6 text-center text-sm text-red-700">{error}</div>
        ) : (
          <div className="grid h-full place-items-center text-sm text-muted"><span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Generating PDF…</span></div>
        )}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <a href={url ?? undefined} download={fileName} aria-disabled={!url} className={`inline-flex items-center gap-2 rounded-xl bg-teal-900 px-4 py-2.5 text-sm font-semibold text-white ${url ? "hover:bg-teal-800" : "pointer-events-none opacity-45"}`}>
          <Download className="h-4 w-4" /> Download PDF
        </a>
        <Button variant="secondary" disabled={!url} onClick={() => url && window.open(url, "_blank", "noopener")}>
          <Printer className="h-4 w-4" /> Open to print
        </Button>
      </div>
      <p className="mt-3 text-xs text-muted">Watermarked “SAMPLE / NOT FOR CLINICAL USE”. The demo confirmation is not a legal e-signature.</p>
    </Card>
  );
}

function useVoices() {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [supported, setSupported] = useState<boolean | null>(null);
  useEffect(() => {
    if (!("speechSynthesis" in window)) { setSupported(false); return; }
    setSupported(true);
    const load = () => setVoices(window.speechSynthesis.getVoices());
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => { window.speechSynthesis.removeEventListener("voiceschanged", load); window.speechSynthesis.cancel(); };
  }, []);
  return { voices, supported };
}

type TtsHealth = { enabled: boolean; model: string };
let ttsHealth: Promise<TtsHealth> | null = null;
const loadTtsHealth = () =>
  (ttsHealth ??= fetch("/api/health/voice", { cache: "no-store" }).then((r) => r.json()).then((j) => ({ enabled: !!j.tts?.enabled, model: j.tts?.model ?? "" })).catch(() => ({ enabled: false, model: "" })));

const langName = (l: Language) => `${pack(l).name} · ${pack(l).nativeName}`;
const fmtDur = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "–:––");

/** Browser speechSynthesis fallback — always labelled as such, never presented as ElevenLabs. */
function useBrowserTts(script: ScriptLine[], lang: Language) {
  const { voices, supported } = useVoices();
  const [playing, setPlaying] = useState(false);
  const [line, setLine] = useState(-1);
  const runId = useRef(0);
  const exact = voices.find((v) => v.lang.toLowerCase().startsWith(lang));
  const fallbackLocale = pack(lang).browserFallbackLocale;
  const fallback = fallbackLocale ? voices.find((v) => v.lang.toLowerCase().startsWith(fallbackLocale.slice(0, 2).toLowerCase())) : undefined;
  const voice = exact ?? fallback;
  const warning = supported === false
    ? "This browser has no speech synthesis. The script is shown as text only."
    : exact ? null
    : fallback ? `No ${pack(lang).name} voice is installed on this device. The browser fallback uses a ${fallback.lang} voice, so ${pack(lang).name} pronunciation will be inaccurate.`
    : voices.length === 0 ? `No browser voices are available yet. Playback may use a default voice that cannot read ${pack(lang).name}.`
    : `No ${pack(lang).name} voice is installed on this device. A suitable regional-language browser voice is unavailable.`;
  const stop = () => { runId.current++; window.speechSynthesis?.cancel(); setPlaying(false); setLine(-1); };
  const play = () => {
    if (!supported) return;
    stop();
    const id = ++runId.current;
    setPlaying(true);
    const speakFrom = (i: number) => {
      if (id !== runId.current) return;
      if (i >= script.length) { setPlaying(false); setLine(-1); return; }
      const u = new SpeechSynthesisUtterance(script[i].text);
      u.lang = exact?.lang ?? voice?.lang ?? pack(lang).locale;
      if (voice) u.voice = voice;
      u.rate = 0.9;
      u.onstart = () => id === runId.current && setLine(i);
      u.onend = () => speakFrom(i + 1);
      u.onerror = () => { if (id === runId.current) { setPlaying(false); setLine(-1); } };
      window.speechSynthesis.speak(u);
    };
    speakFrom(0);
  };
  useEffect(() => stop, [lang]); // eslint-disable-line react-hooks/exhaustive-deps
  return { supported, warning, playing, line, play, stop };
}

function AudioPanel({ rx, patient }: { rx: Prescription; patient: Patient }) {
  const [lang, setLang] = useState<Language>(patient.language);
  const [tts, setTts] = useState<TtsHealth | null>(null);
  const [clip, setClip] = useState<PatientAudio | null>(null);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [reused, setReused] = useState(false);
  const [checking, setChecking] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState<Record<Language, boolean>>(() => Object.fromEntries(LANGUAGE_CODES.map((c) => [c, false])) as Record<Language, boolean>);
  const [scriptOpen, setScriptOpen] = useState(true);
  const [showBrowser, setShowBrowser] = useState(false);
  const [whatsapp, setWhatsapp] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [mp3, setMp3] = useState({ playing: false, current: 0, duration: NaN });

  const spoken = useMemo(() => buildPatientScript(rx.draft, patient, lang, { spoken: true }), [rx.draft, patient, lang]);
  const written = useMemo(() => buildPatientScript(rx.draft, patient, lang), [rx.draft, patient, lang]);
  const browser = useBrowserTts(spoken, lang);
  const revision = currentRevision(rx);
  const cloud = tts?.enabled === true;

  useEffect(() => { let live = true; loadTtsHealth().then((h) => live && setTts(h)); return () => { live = false; }; }, []);

  // Load a cached clip for this exact revision + language (no API call). Purge clips from older revisions.
  useEffect(() => {
    let live = true;
    setChecking(true); setClip(null); setReused(false); setError(null);
    setMp3({ playing: false, current: 0, duration: NaN });
    void purgePatientAudio(rx.id, revision);
    getPatientAudio(rx, lang).then((c) => { if (!live) return; setClip(c); setReused(!!c); setChecking(false); });
    return () => { live = false; };
  }, [rx, lang, revision]);

  useEffect(() => {
    if (!clip) { setClipUrl(null); return; }
    const url = URL.createObjectURL(clip.blob);
    setClipUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [clip]);

  const generate = async () => {
    setGenerating(true); setError(null);
    try {
      const { audio, reused: wasReused } = await generatePatientAudio(rx, patient, lang);
      setClip(audio); setReused(wasReused);
      if (!wasReused) actions.recordPatientAudio(rx.id, lang, { model: audio.model, voiceId: audio.voiceId, chars: audio.chars });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  const el = () => audioRef.current;
  const togglePlay = () => { const a = el(); if (!a) return; browser.stop(); if (a.paused) void a.play(); else a.pause(); };
  const replay = () => { const a = el(); if (!a) return; browser.stop(); a.currentTime = 0; void a.play(); };
  const stopMp3 = () => { const a = el(); if (a) { a.pause(); a.currentTime = 0; } };
  const fileName = `parchi-SAMPLE-${rx.id}-${lang}.mp3`;

  return (
    <Card className="p-5 sm:p-6">
      <SectionTitle
        eyebrow="Patient Audio Instructions"
        title="Voice message"
        action={
          <span className="flex items-center gap-2">
            {tts === null ? <Badge>…</Badge> : cloud ? <Badge tone="teal"><Sparkles className="h-3 w-3" /> Patient voice message</Badge> : <Badge tone="amber">Device voice (fallback)</Badge>}
          </span>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ivory-deep/60 px-3 py-2 text-sm">
        <span><span className="font-semibold text-teal-950">{patient.name}</span> <span className="text-muted">· prefers {langName(patient.language)}</span></span>
        <div className="flex flex-wrap gap-1 rounded-xl border border-line bg-white p-1" role="group" aria-label="Audio language">
          {LANGUAGE_CODES.map((l) => (
            <button key={l} onClick={() => { stopMp3(); setLang(l); }} aria-pressed={lang === l} className={`rounded-lg px-3 py-1 text-sm font-medium ${lang === l ? "bg-teal-900 text-white" : "text-muted hover:bg-ivory-deep"}`}>
              {pack(l).nativeName}
            </button>
          ))}
        </div>
      </div>

      {/* Script review */}
      <button className="mb-2 flex w-full items-center justify-between text-left text-sm font-semibold text-teal-950" onClick={() => setScriptOpen((o) => !o)} aria-expanded={scriptOpen}>
        Patient-language script ({pack(lang).name}) — exactly what will be spoken
        <ChevronDown className={`h-4 w-4 transition ${scriptOpen ? "rotate-180" : ""}`} />
      </button>
      {pack(lang).needsNativeReview && <p className="mb-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{pack(lang).name} wording has not been reviewed by a native speaker yet. Read the script carefully, or have a {pack(lang).name} speaker check it, before sending it to a patient.</p>}
      {scriptOpen && <ScriptView script={spoken} active={browser.line} lang={lang} />}
      <p className="mt-2 text-xs text-muted">Built only from doctor-confirmed fields. Numbers are spoken as words; values are unchanged. Advice is read exactly as confirmed. No indications or extra advice are added.</p>

      {cloud && (
        <div className="mt-4 rounded-2xl border border-line bg-white p-4">
          {checking ? (
            <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin" /> Checking for saved audio…</p>
          ) : clip && clipUrl ? (
            <>
              <audio
                ref={audioRef} src={clipUrl} preload="metadata"
                onLoadedMetadata={(e) => { const duration = e.currentTarget.duration; setMp3((m) => ({ ...m, duration })); }}
                onTimeUpdate={(e) => { const current = e.currentTarget.currentTime; setMp3((m) => ({ ...m, current })); }}
                onPlay={() => setMp3((m) => ({ ...m, playing: true }))}
                onPause={() => setMp3((m) => ({ ...m, playing: false }))}
                onEnded={() => setMp3((m) => ({ ...m, playing: false }))}
              />
              <div className="flex items-center gap-3">
                <button onClick={togglePlay} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-emerald-600 text-white shadow-lg shadow-emerald-600/20 hover:bg-emerald-700" aria-label={mp3.playing ? "Pause" : "Play"}>
                  {mp3.playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
                </button>
                <div className="flex-1">
                  <input type="range" min={0} max={Number.isFinite(mp3.duration) ? mp3.duration : 0} step={0.1} value={mp3.current} aria-label="Seek"
                    onChange={(e) => { const a = el(); if (a) a.currentTime = Number(e.target.value); }} className="w-full accent-emerald-600" />
                  <div className="flex justify-between text-xs text-muted"><span>{fmtDur(mp3.current)}</span><span>{fmtDur(mp3.duration)}</span></div>
                </div>
                <Button variant="secondary" className="px-3 py-2" onClick={replay} aria-label="Replay"><RotateCcw className="h-4 w-4" /></Button>
                <a href={clipUrl} download={fileName} className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-teal-900 hover:border-emerald-500"><Download className="h-4 w-4" /> MP3</a>
              </div>
              <p className="mt-2 text-xs text-muted">
                Generated {new Date(clip.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })} from the confirmed prescription
                {reused ? " · saved for replay (no new generation)" : ""}
              </p>
            </>
          ) : (
            <>
              <label className="mb-3 flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-600" checked={reviewed[lang]} onChange={(e) => setReviewed((r) => ({ ...r, [lang]: e.target.checked }))} />
                <span>I have reviewed this {pack(lang).name} script and it matches my confirmed prescription.</span>
              </label>
              <Button variant="confirm" className="w-full" disabled={!reviewed[lang] || generating || !revision} onClick={generate}>
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Volume2 className="h-4 w-4" />}
                {generating ? "Generating voice message… (can take ~15 s)" : "Generate Voice Message"}
              </Button>
              <p className="mt-2 text-xs text-muted">Generated once per language for this confirmed version, then saved for replay. Nothing is generated automatically.</p>
            </>
          )}
          {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error} You can use the browser voice fallback below.</p>}
        </div>
      )}

      {/* Browser fallback: always honest about what it is */}
      {(!cloud || showBrowser || error) ? (
        <div className="mt-4 rounded-2xl border border-dashed border-line p-4">
          <p className="mb-2 text-sm font-semibold text-teal-950">Device voice (fallback) — your browser&apos;s built-in voice, lower quality</p>
          {browser.warning && <p className="mb-3 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{browser.warning}</p>}
          <div className="flex gap-2">
            <Button onClick={() => { stopMp3(); browser.play(); }} disabled={!browser.supported || browser.playing}><Play className="h-4 w-4" /> Play</Button>
            <Button variant="secondary" onClick={browser.stop} disabled={!browser.playing}><Square className="h-4 w-4" /> Stop</Button>
          </div>
        </div>
      ) : (
        <button className="mt-3 text-xs font-semibold text-muted underline" onClick={() => setShowBrowser(true)}>Use browser voice instead (fallback)</button>
      )}

      <WhatsAppSend rx={rx} patient={patient} />

      <Button variant="secondary" className="mt-4 w-full" onClick={() => setWhatsapp(true)}>
        <MessageCircle className="h-4 w-4" /> Preview WhatsApp message
      </Button>

      {whatsapp && (
        <WhatsAppPreview
          patient={patient} script={written} clipUrl={cloud ? clipUrl : null} cloud={cloud}
          browserPlaying={browser.playing} onBrowserPlay={browser.play} onBrowserStop={browser.stop}
          onClose={() => { browser.stop(); setWhatsapp(false); }}
        />
      )}
    </Card>
  );
}

function ScriptView({ script, active, lang }: { script: ScriptLine[]; active: number; lang: Language }) {
  return (
    <ol className="space-y-1.5 rounded-2xl bg-ivory-deep/60 p-4 text-[15px] leading-relaxed" lang={lang}>
      {script.map((l, i) => (
        <li key={i} className={`rounded-lg px-2 py-1 transition ${i === active ? "bg-emerald-100 text-emerald-950" : l.kind === "medicine" ? "font-medium text-teal-950" : "text-muted"}`}>
          {i === active && <Volume2 className="mr-1 inline h-4 w-4 text-emerald-700" />}{l.text}
        </li>
      ))}
    </ol>
  );
}

function WhatsAppPreview({ patient, script, clipUrl, cloud, browserPlaying, onBrowserPlay, onBrowserStop, onClose }: {
  patient: Patient; script: ScriptLine[]; clipUrl: string | null; cloud: boolean;
  browserPlaying: boolean; onBrowserPlay: () => void; onBrowserStop: () => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [mp3Playing, setMp3Playing] = useState(false);
  const [dur, setDur] = useState(NaN);
  useEffect(() => {
    ref.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  const now = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  const hasMp3 = !!clipUrl;
  const playing = hasMp3 ? mp3Playing : browserPlaying;
  const toggle = () => {
    if (hasMp3) { const a = audio.current; if (!a) return; if (a.paused) void a.play(); else a.pause(); }
    else if (!cloud) (browserPlaying ? onBrowserStop() : onBrowserPlay());
  };
  const canPlay = hasMp3 || !cloud;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-teal-950/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label="WhatsApp preview — not sent" className="w-full max-w-sm overflow-hidden rounded-[2rem] border-8 border-slate-900 bg-[#efe7dd] shadow-2xl outline-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 bg-[#075e54] px-4 py-3 text-white">
          <div className="grid h-9 w-9 place-items-center rounded-full bg-white/20 text-sm font-bold">{patient.name[0]}</div>
          <div className="flex-1 leading-tight">
            <p className="text-sm font-semibold">{patient.name}</p>
            <p className="text-[11px] text-white/70">{patient.phone || "No phone on file"} · synthetic</p>
          </div>
          <button onClick={onClose} aria-label="Close preview"><X className="h-5 w-5" /></button>
        </div>
        <div className="bg-amber-300 px-3 py-1.5 text-center text-xs font-bold text-amber-950">WhatsApp preview — not sent.</div>
        <div className="max-h-[60vh] space-y-2 overflow-y-auto p-3">
          <div className="ml-auto max-w-[85%] rounded-xl rounded-tr-none bg-[#dcf8c6] p-2.5 shadow-sm">
            {hasMp3 && <audio ref={audio} src={clipUrl!} preload="metadata" onLoadedMetadata={(e) => setDur(e.currentTarget.duration)} onPlay={() => setMp3Playing(true)} onPause={() => setMp3Playing(false)} onEnded={() => setMp3Playing(false)} />}
            <div className="flex items-center gap-2.5">
              <button onClick={toggle} disabled={!canPlay} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#075e54] text-white disabled:opacity-40" aria-label={playing ? "Pause voice note" : "Play voice note"}>
                {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <div className="flex h-7 flex-1 items-center gap-[3px]" aria-hidden>
                {Array.from({ length: 26 }).map((_, i) => (
                  <span key={i} className={`w-[3px] rounded-full ${playing ? "animate-pulse bg-[#075e54]" : "bg-[#075e54]/50"}`} style={{ height: `${25 + ((i * 37) % 70)}%`, animationDelay: `${i * 40}ms` }} />
                ))}
              </div>
              {hasMp3 && <span className="text-[11px] text-slate-600">{fmtDur(dur)}</span>}
            </div>
            <p className="mt-1 text-right text-[10px] text-slate-500">
              {hasMp3 ? "Voice note" : cloud ? "Generate the voice message first" : "Voice note · device voice"} · {now} · not sent
            </p>
          </div>
          <div className="ml-auto max-w-[85%] whitespace-pre-line rounded-xl rounded-tr-none bg-[#dcf8c6] p-2.5 text-[13px] leading-snug text-slate-800 shadow-sm" lang="hi">
            {script.map((l) => l.text).join("\n")}
            <p className="mt-1 text-right text-[10px] text-slate-500">{now}</p>
          </div>
          <p className="mx-auto w-fit rounded-md bg-white/80 px-2 py-1 text-center text-[11px] text-slate-600"><FileText className="mr-1 inline h-3 w-3" />SAMPLE prescription PDF would be attached</p>
        </div>
      </div>
    </div>
  );
}
