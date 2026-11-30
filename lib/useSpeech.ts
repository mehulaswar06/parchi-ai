"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/* Minimal typings for the (prefixed) Web Speech API. */
interface SRAlternative { transcript: string }
interface SRResult { isFinal: boolean; 0: SRAlternative; length: number }
interface SREvent { resultIndex: number; results: { length: number; [i: number]: SRResult } }
interface SRErrorEvent { error: string }
interface SR {
  lang: string; continuous: boolean; interimResults: boolean;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: SREvent) => void) | null;
  onerror: ((e: SRErrorEvent) => void) | null;
  onend: (() => void) | null;
}
type SRCtor = new () => SR;

const ERRORS: Record<string, string> = {
  "not-allowed": "Microphone permission was blocked. Allow it in the browser's site settings, or type the dictation below.",
  "service-not-allowed": "Speech recognition is not allowed in this browser context. Type the dictation below instead.",
  "no-speech": "No speech was heard. Try again closer to the microphone, or type below.",
  "audio-capture": "No microphone was found. Connect one, or type the dictation below.",
  network: "The browser's speech service could not be reached. Type the dictation below instead.",
  aborted: "Listening stopped.",
};

export function useSpeech(lang = "hi-IN") {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const rec = useRef<SR | null>(null);
  const media = useRef<{ stream: MediaStream; ctx: AudioContext; raf: number } | null>(null);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
    setSupported(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
  }, []);

  const stopMeter = useCallback(() => {
    if (!media.current) return;
    cancelAnimationFrame(media.current.raf);
    media.current.stream.getTracks().forEach((t) => t.stop()); // nothing is recorded or stored
    media.current.ctx.close().catch(() => {});
    media.current = null;
    setLevel(0);
  }, []);

  /** Live input level only (for the visual meter). Audio samples are never kept. */
  const startMeter = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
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
        if (media.current) media.current.raf = requestAnimationFrame(tick);
      };
      media.current = { stream, ctx, raf: requestAnimationFrame(tick) };
    } catch {
      /* meter is optional; recognition reports permission errors itself */
    }
  }, []);

  const stop = useCallback(() => {
    rec.current?.stop();
    stopMeter();
    setListening(false);
  }, [stopMeter]);

  const start = useCallback(
    (onFinal: (text: string) => void) => {
      const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
      const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (!Ctor) { setError("Live speech recognition isn't supported in this browser. Type the dictation below, or load the sample."); return; }
      setError(null);
      setInterim("");
      const r = new Ctor();
      r.lang = lang;
      r.continuous = true;
      r.interimResults = true;
      r.onresult = (e) => {
        let live = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          if (res.isFinal) onFinal(res[0].transcript.trim());
          else live += res[0].transcript;
        }
        setInterim(live);
      };
      r.onerror = (e) => { if (e.error !== "aborted") setError(ERRORS[e.error] ?? `Speech recognition error (${e.error}). Type the dictation below instead.`); };
      r.onend = () => { setListening(false); setInterim(""); stopMeter(); };
      try {
        r.start();
        rec.current = r;
        setListening(true);
        void startMeter();
      } catch {
        setError("Could not start the microphone. Type the dictation below instead.");
      }
    },
    [lang, startMeter, stopMeter],
  );

  useEffect(() => () => { rec.current?.abort(); stopMeter(); }, [stopMeter]);

  return { supported, listening, interim, error, level, start, stop, clearError: () => setError(null) };
}
