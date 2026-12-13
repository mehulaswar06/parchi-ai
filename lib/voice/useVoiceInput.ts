"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ConsentInput } from "../consultation";
import type { DiarizedTurn } from "../types";
import { useSpeech } from "../useSpeech";

export type VoiceProvider = "elevenlabs" | "browser";

export interface VoiceHealth { provider: VoiceProvider; elevenLabsEnabled: boolean; model: string; maxSeconds: number }

/* One health request per page load, shared by every mic on the page. Falls back to Browser on any failure. */
let healthPromise: Promise<VoiceHealth> | null = null;
export function loadVoiceHealth(): Promise<VoiceHealth> {
  healthPromise ??= fetch("/api/health/voice", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .catch(() => ({ provider: "browser", elevenLabsEnabled: false, model: "", maxSeconds: 180 }) as VoiceHealth);
  return healthPromise;
}

/** Chrome/Edge/Firefox record webm/ogg opus; Safari records mp4/aac. First supported wins. */
const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/ogg;codecs=opus", "audio/aac"];

const MIC_ERRORS: Record<string, string> = {
  NotAllowedError: "Microphone permission was blocked. Allow it in the browser's site settings, or type the dictation instead.",
  SecurityError: "The microphone needs a secure context (https or localhost).",
  NotFoundError: "No microphone was found. Connect one, or type the dictation instead.",
  NotReadableError: "The microphone is in use by another app or unavailable.",
  OverconstrainedError: "The microphone could not be opened with the requested settings.",
};

export interface TranscriptionMeta { languageCode: string | null; model: string; fallbackUsed: boolean; durationSec?: number; turns?: DiarizedTurn[] }

/** Consultation capture: diarized transcription. The consent record for THIS recording is sent with the audio and checked by the server. */
export interface RecordOptions { diarize?: { consent: ConsentInput }; maxSeconds?: number }

/** Records real microphone audio in memory, uploads it once for transcription, then discards it. */
export function useRecorder(maxSeconds = 180) {
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const res = useRef<{ stream: MediaStream; ctx: AudioContext; raf: number; timer: ReturnType<typeof setInterval>; rec: MediaRecorder; started: number } | null>(null);
  const onDone = useRef<((text: string, meta: TranscriptionMeta) => void) | null>(null);
  const opts = useRef<RecordOptions | undefined>(undefined);

  const release = useCallback(() => {
    const r = res.current;
    if (!r) return;
    cancelAnimationFrame(r.raf);
    clearInterval(r.timer);
    r.stream.getTracks().forEach((t) => t.stop()); // releases the mic (indicator turns off)
    r.ctx.close().catch(() => {});
    res.current = null;
    setLevel(0);
    setRecording(false);
  }, []);

  const upload = useCallback(async (blob: Blob, durationSec: number) => {
    setTranscribing(true);
    try {
      const form = new FormData();
      form.append("audio", blob, "dictation");
      form.append("durationSec", durationSec.toFixed(2));
      const diarize = opts.current?.diarize;
      if (diarize) { form.append("diarize", "true"); form.append("consent", JSON.stringify(diarize.consent)); }
      const r = await fetch("/api/voice/transcribe", { method: "POST", body: form });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Transcription failed (HTTP ${r.status}).`);
      if (!j.text) throw new Error("No speech was recognised in the recording. Try again, or type the dictation.");
      onDone.current?.(j.text, { languageCode: j.languageCode ?? null, model: j.model, fallbackUsed: !!j.fallbackUsed, durationSec, ...(Array.isArray(j.turns) ? { turns: j.turns } : {}) });
    } catch (e) {
      setError((e as Error).message || "Transcription failed. Type the dictation instead.");
    } finally {
      setTranscribing(false); // blob goes out of scope here; nothing is persisted
    }
  }, []);

  const stop = useCallback(() => {
    const r = res.current;
    if (r && r.rec.state !== "inactive") r.rec.stop(); // onstop handles release + upload
    else release();
  }, [release]);

  const start = useCallback(async (cb: (text: string, meta: TranscriptionMeta) => void, options?: RecordOptions) => {
    if (res.current || transcribing) return;
    setError(null);
    onDone.current = cb;
    opts.current = options;
    const cap = options?.maxSeconds ?? maxSeconds;
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("This browser cannot record audio. Type the dictation, or load the sample.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
    } catch (e) {
      setError(MIC_ERRORS[(e as Error).name] ?? "Could not open the microphone. Type the dictation instead.");
      return;
    }
    const mimeType = MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported?.(m));
    let rec: MediaRecorder;
    try {
      rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      setError("This browser could not start an audio recorder. Type the dictation instead.");
      return;
    }
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onerror = () => { setError("Recording failed. Try again, or type the dictation."); release(); };
    rec.onstop = () => {
      const started = res.current?.started ?? Date.now();
      const durationSec = (Date.now() - started) / 1000;
      const type = (rec.mimeType || mimeType || "audio/webm").split(";")[0];
      release();
      const blob = new Blob(chunks, { type });
      chunks.length = 0;
      if (durationSec < 0.6 || blob.size === 0) { setError("Recording was too short. Hold the mic on while you speak."); return; }
      void upload(blob, durationSec);
    };

    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += ((v - 128) / 128) ** 2;
      setLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
      if (res.current) res.current.raf = requestAnimationFrame(tick);
    };
    const started = Date.now();
    const timer = setInterval(() => {
      const s = (Date.now() - started) / 1000;
      setSeconds(s);
      if (s >= cap) rec.state !== "inactive" && rec.stop(); // hard cap
    }, 250);
    res.current = { stream, ctx, raf: requestAnimationFrame(tick), timer, rec, started };
    setSeconds(0);
    rec.start(1000);
    setRecording(true);
  }, [maxSeconds, release, transcribing, upload]);

  // Unmount / navigation: drop the recording without uploading.
  useEffect(() => () => {
    const r = res.current;
    if (r) { r.rec.onstop = null; if (r.rec.state !== "inactive") r.rec.stop(); }
    release();
  }, [release]);

  return { recording, transcribing, error, level, seconds, start, stop, clearError: () => setError(null) };
}

/**
 * Single mic API used by the dictation screen and the correction box.
 * Provider is ElevenLabs when the server has it enabled, otherwise the browser's SpeechRecognition.
 */
export function useVoiceInput(browserLang = "hi-IN") {
  const [health, setHealth] = useState<VoiceHealth | null>(null);
  useEffect(() => { let live = true; loadVoiceHealth().then((h) => live && setHealth(h)); return () => { live = false; }; }, []);
  const browser = useSpeech(browserLang);
  const recorder = useRecorder(health?.maxSeconds ?? 180);
  const provider: VoiceProvider | null = health ? health.provider : null;
  const cloud = provider === "elevenlabs";

  return {
    provider,
    model: health?.model ?? null,
    ready: health !== null,
    supported: cloud ? true : browser.supported,
    listening: cloud ? recorder.recording : browser.listening,
    transcribing: cloud && recorder.transcribing,
    level: cloud ? recorder.level : browser.level,
    seconds: cloud ? recorder.seconds : null,
    interim: cloud ? "" : browser.interim,
    error: cloud ? recorder.error : browser.error,
    clearError: cloud ? recorder.clearError : browser.clearError,
    start: (onText: (text: string, meta?: TranscriptionMeta) => void) => (cloud ? void recorder.start(onText) : browser.start(onText)),
    stop: cloud ? recorder.stop : browser.stop,
  };
}

export const hasDevanagari = (s: string) => /[ऀ-ॿ]/.test(s);
export const fmtSeconds = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
