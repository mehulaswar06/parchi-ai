"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { motion, useMotionValueEvent, useScroll, useTransform, type MotionValue } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowRight, Rewind } from "lucide-react";
import { drawSlip, SLIP_H, SLIP_W, type SlipFonts } from "./slipTexture";
import { SCENES, slipBlur, slipState, T, win } from "./timeline";

const World = dynamic(() => import("./World"), { ssr: false });

type Mode = "pending" | "3d" | "still";
type Range = [number, number, number, number];

/* ------------------------------------------------------------------ captions */

function useFade(p: MotionValue<number>, r: Range) {
  const holds = r[3] > 1;
  const opacity = useTransform(p, holds ? [r[0], r[1]] : r, holds ? [0, 1] : [0, 1, 1, 0]);
  const y = useTransform(p, holds ? [r[0], r[1]] : r, holds ? [24, 0] : [24, 0, 0, -24]);
  const pointerEvents = useTransform(opacity, (o) => (o > 0.5 ? "auto" : "none"));
  const visibility = useTransform(opacity, (o) => (o < 0.01 ? "hidden" : "visible"));
  return { opacity, y, pointerEvents, visibility };
}

function Caption({ p, r, children }: { p: MotionValue<number>; r: Range; children: React.ReactNode }) {
  const s = useFade(p, r);
  return (
    <motion.div style={s} className="absolute inset-x-0 bottom-0 lg:inset-y-0 lg:flex lg:flex-col lg:justify-center">
      <div>{children}</div>
    </motion.div>
  );
}

function Who({ children, tone }: { children: React.ReactNode; tone: "today" | "parchi" | "rewind" }) {
  const c = tone === "parchi" ? "bg-peacock text-paper-raised" : tone === "rewind" ? "bg-haldi text-kohl" : "bg-sindoor text-paper-raised";
  return <p className={`inline-flex rounded-full px-3 py-0.5 font-sign text-[14px] font-bold leading-6 ${c}`}>{children}</p>;
}

const statement = "mt-2 font-sign text-[clamp(1.75rem,3.4vw,3.2rem)] font-extrabold leading-[1.02] tracking-[-0.02em] text-kohl [text-wrap:balance]";
const body = "mt-2.5 max-w-[40ch] text-[16px] leading-relaxed text-kohl-soft sm:text-[17px]";

function Cta({ className = "" }: { className?: string }) {
  return (
    <Link href="/dashboard" className={`group inline-flex items-center gap-2 rounded-full border-[3px] border-kohl bg-peacock px-6 py-3 font-sign text-[17px] font-bold text-paper-raised shadow-[4px_4px_0_#2a1b2d] transition-[transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:shadow-[6px_6px_0_#2a1b2d] active:translate-y-0 active:shadow-[2px_2px_0_#2a1b2d] ${className}`}>
      Experience Parchi <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}

/* ---------------------------------------------------------------------- rail */

function Rail({ active, onJump }: { active: number; onJump: (i: number) => void }) {
  return (
    <ol className="grid grid-cols-6" aria-label="Story stops">
      {SCENES.map((s, i) => {
        const parchi = s.id === "parchi";
        const rewind = s.id === "rewind";
        const on = i === active;
        const reached = i <= active;
        return (
          <li key={s.id} className="relative">
            {i < SCENES.length - 1 && (
              <span aria-hidden className={`absolute left-3 right-0 top-[10px] h-[5px] ${i >= 4 ? "track-solid text-peacock" : "track-dash-x text-sindoor"} ${i < active ? "opacity-100" : "opacity-25"}`} />
            )}
            <button type="button" onClick={() => onJump(i)} aria-current={on ? "step" : undefined} className="group relative z-10 flex flex-col items-start gap-1 text-left">
              <span
                aria-hidden
                className={`h-[25px] w-[25px] border-[3px] border-kohl transition-transform duration-200 ${rewind ? "rounded-[6px]" : "rounded-full"} ${reached ? (parchi ? "bg-peacock" : rewind ? "bg-haldi" : "bg-sindoor") : "bg-paper-raised"} ${on ? "scale-[1.2]" : ""}`}
              />
              <span className={`hidden font-sign text-[14px] font-bold leading-none sm:block ${on ? "text-kohl" : "text-dusk group-hover:text-kohl"}`}>{s.en}</span>
              <span className="sr-only">{`Jump to: ${s.en}`}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/* --------------------------------------------------------------- the close-up */

/** Sunita's slip, up close: crisp in the doctor's room, out of focus once it leaves. */
function SlipLens({ p, fonts }: { p: MotionValue<number>; fonts: SlipFonts }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const last = useRef(-1);
  const blur = useTransform(p, (v) => `blur(${slipBlur(v).toFixed(2)}px)`);
  const guess = useTransform(p, (v) => win(v, 0.29, 0.415));
  const guessV = useTransform(guess, (o) => (o < 0.01 ? "hidden" : "visible"));
  const draw = (v: number) => {
    const q = Math.round(v * 800);
    if (q === last.current || !cv.current) return;
    last.current = q;
    drawSlip(cv.current.getContext("2d")!, slipState(v), fonts);
  };
  useEffect(() => draw(p.get()));
  useMotionValueEvent(p, "change", draw);
  const label = useTransform(p, (v): string => (v > T.rewind + 0.03 ? "The Parchi sheet" : v > 0.16 ? "Sunita's parchi" : "The doctor's slip"));
  return (
    <figure className="w-[88px] rotate-[2deg] rounded-[10px] border-[3px] border-kohl bg-paper-raised p-1.5 shadow-[5px_5px_0_#2a1b2d] sm:w-[220px] sm:p-2">
      <div className="relative overflow-hidden rounded-[4px]">
        <motion.canvas ref={cv} width={SLIP_W} height={SLIP_H} style={{ filter: blur }} className="block h-auto w-full" aria-hidden />
        <motion.svg style={{ opacity: guess, visibility: guessV }} viewBox="0 0 768 1024" className="absolute inset-0 h-full w-full" aria-hidden>
          <ellipse cx="380" cy="352" rx="310" ry="62" fill="none" stroke="#d9412a" strokeWidth="9" transform="rotate(-3 380 352)" />
          <text x="300" y="270" fill="#d9412a" fontSize="64" fontWeight="700" fontFamily="var(--nf-hand)">Para…zol 500?</text>
          <text x="560" y="470" fill="#d9412a" fontSize="64" fontWeight="700" fontFamily="var(--nf-hand)">?</text>
        </motion.svg>
      </div>
      <motion.figcaption className="mt-1.5 hidden font-hand text-[15px] leading-none text-kohl sm:block">{label}</motion.figcaption>
    </figure>
  );
}

/* ----------------------------------------------------------------- still mode */

function SlipStill({ v, fonts }: { v: number; fonts: SlipFonts }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) drawSlip(ref.current.getContext("2d")!, slipState(v), fonts);
  }, [v, fonts]);
  return <canvas ref={ref} width={SLIP_W} height={SLIP_H} style={{ filter: `blur(${slipBlur(v)}px)` }} className="h-auto w-full max-w-[240px] rounded-[6px] border-[3px] border-kohl" aria-hidden />;
}

/* ---------------------------------------------------------------------- main */

export function PrescriptionStory() {
  const container = useRef<HTMLElement>(null);
  const { scrollYProgress: p } = useScroll({ target: container, offset: ["start start", "end end"] });
  const [mode, setMode] = useState<Mode>("pending");
  const [fonts, setFonts] = useState<SlipFonts | null>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const probe = document.createElement("canvas");
    const webgl = !!(probe.getContext("webgl2") || probe.getContext("webgl"));
    const landing = document.querySelector(".landing") ?? document.body;
    const sign = document.createElement("span");
    sign.className = "font-sign";
    landing.appendChild(sign);
    const f = { text: getComputedStyle(landing).fontFamily, sign: getComputedStyle(sign).fontFamily };
    sign.remove();
    document.fonts.ready.then(() => {
      setFonts(f);
      setMode(reduced || !webgl ? "still" : "3d");
    });
  }, []);

  useMotionValueEvent(p, "change", (v) => {
    let i = 0;
    SCENES.forEach((s, k) => { if (v >= s.at - 0.004) i = k; });
    setActive(i);
  });

  const introFade = { opacity: useTransform(p, [0, 0.02, 0.04], [1, 1, 0]), y: useTransform(p, [0, 0.04], [0, -24]) };
  const introPE = useTransform(introFade.opacity, (o) => (o > 0.5 ? "auto" : "none"));
  const rewindO = useTransform(p, [T.rewind - 0.004, T.rewind + 0.008, T.parchi - 0.012, T.parchi + 0.002], [0, 1, 1, 0]);
  const rewindV = useTransform(rewindO, (o) => (o < 0.01 ? "hidden" : "visible"));
  const stageFilter = useTransform(rewindO, (o) => `sepia(${o * 0.55}) saturate(${1 - o * 0.3}) contrast(${1 + o * 0.08})`);

  function jump(i: number) {
    const el = container.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const travel = el.offsetHeight - window.innerHeight;
    const target = [0.06, 0.2, 0.31, 0.53, 0.645, 0.7][i];
    window.scrollTo({ top: top + target * travel, behavior: "smooth" });
  }

  const intro = (
    <>
      <p lang="hi" className="font-hand text-[clamp(1.2rem,2vw,1.6rem)] leading-none text-peacock-deep">बोलकर लिखो। समझकर लो।</p>
      <h1 id="hero-title" className="mt-2 font-sign text-[clamp(2.4rem,4.8vw,4.5rem)] font-extrabold leading-[0.95] tracking-[-0.025em] text-kohl [text-wrap:balance]">
        The doctor speaks. <span className="text-peacock">The patient understands.</span>
      </h1>
      <p className={body}>Follow Sunita&apos;s prescription from the doctor&apos;s desk to the chemist to her home. First the way it goes today, then with Parchi.</p>
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Cta />
        {mode !== "still" && <span className="inline-flex items-center gap-2 font-sign text-[15px] font-bold text-dusk"><ArrowDown className="h-4 w-4" aria-hidden />Scroll to follow her</span>}
      </div>
    </>
  );

  const captions: { r: Range; still: number; node: React.ReactNode }[] = [
    {
      r: [0.03, 0.045, 0.14, 0.155], still: 0.12,
      node: (<><Who tone="today">In the clinic</Who><p className={statement}>In the room, it all makes sense.</p><p className={body}>Dr. Sharma explains the dose, scribbles it in eight seconds and calls the next token. 142 people are still waiting.</p></>),
    },
    {
      r: [0.155, 0.17, 0.245, 0.26], still: 0.24,
      node: (<><Who tone="today">In Sunita&apos;s hand</Who><p className={statement}>Outside, the slip goes blurry.</p><p className={body}>She can&apos;t read it, and what the doctor said is already slipping away. Morning or night? Before food or after?</p></>),
    },
    {
      r: [0.26, 0.275, 0.415, 0.43], still: 0.36,
      node: (<><Who tone="today">At the chemist</Who><p className={statement}>The chemist guesses.</p><p className={body}>He can&apos;t read it either. He picks a strip that looks close enough. The doctor never prescribed it.</p><p className="mt-2 text-[13px] text-dusk">The medicine name is made up.</p></>),
    },
    {
      r: [0.47, 0.49, 0.605, 0.62], still: 0.55,
      node: (<><Who tone="today">At home</Who><p className={statement}>At home, nobody remembers.</p><p className={body}>Before food or after? Three days or five? Why this medicine at all? Doses get missed, the fever stays, and nobody calls to check.</p></>),
    },
    {
      r: [0.62, 0.632, 0.668, 0.68], still: 0.64,
      node: (<><Who tone="rewind">Rewind</Who><p className={statement}>Same doctor. Same minute. <span className="text-peacock">This time with Parchi.</span></p></>),
    },
    {
      r: [0.68, 0.692, 0.79, 0.805], still: 0.78,
      node: (<><Who tone="parchi">With Parchi</Who><p className={statement}>The doctor just speaks.</p><p className={body}>Parchi drafts the prescription and flags anything missing. Nothing leaves the room until the doctor reads it and approves.</p></>),
    },
    {
      r: [0.805, 0.82, 0.88, 0.895], still: 0.86,
      node: (<><Who tone="parchi">With Parchi</Who><p className={statement}>The chemist reads it right.</p><p className={body}>A printed sheet with the medicine, the dose and the timing. Nothing left to guess.</p></>),
    },
    {
      r: [0.895, 0.915, 1, 1.01], still: 0.98,
      node: (<><Who tone="parchi">With Parchi</Who><p className={statement}>And Sunita <span className="text-peacock">understands.</span></p><p className={body}>Parchi calls her phone, and she hears the doctor&apos;s approved instructions in her own language, as often as she needs.</p><Cta className="mt-5" /></>),
    },
  ];

  if (mode === "still" && fonts) {
    return (
      <section className="bg-paper" aria-labelledby="hero-title">
        <div className="mx-auto max-w-6xl px-5 pb-20 pt-12 sm:px-8">
          <div className="max-w-3xl">{intro}</div>
          <ol className="mt-16 space-y-14">
            {captions.filter((_, i) => i !== 4).map((c, i) => (
              <li key={i} className="grid items-center gap-6 sm:grid-cols-[1fr_auto]">
                <div>{c.node}</div>
                <SlipStill v={c.still} fonts={fonts} />
              </li>
            ))}
          </ol>
        </div>
      </section>
    );
  }

  return (
    <section ref={container} className="relative h-[820vh] bg-paper" aria-labelledby="hero-title">
      <div className="sticky top-[61px] h-[calc(100svh-61px)] overflow-hidden">
        {/* the world */}
        <motion.div style={{ filter: stageFilter }} className="absolute inset-0">
          {mode === "3d" && fonts && <World progress={p} fonts={fonts} />}
        </motion.div>
        {/* readability wash behind the words */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[52%] bg-gradient-to-t from-paper from-55% to-transparent lg:inset-y-0 lg:left-0 lg:h-auto lg:w-[52%] lg:bg-gradient-to-r lg:from-paper lg:from-45%" />

        {/* rewind tape */}
        <motion.div style={{ opacity: rewindO, visibility: rewindV }} aria-hidden className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(0deg,rgb(42_27_45/0.05)_0_2px,transparent_2px_6px)]">
          <span className="absolute right-6 top-20 inline-flex items-center gap-2 rounded-[8px] border-[3px] border-kohl bg-haldi px-3 py-1 font-sign text-[18px] font-extrabold text-kohl sm:right-10 sm:top-24">
            <Rewind className="h-5 w-5" /> REWIND
          </span>
        </motion.div>

        <div className="relative mx-auto flex h-full max-w-7xl flex-col px-5 pb-6 pt-4 sm:px-8 lg:pb-10">
          <div className="max-w-xl lg:max-w-2xl">
            <Rail active={active} onJump={jump} />
          </div>
          <div className="relative flex-1 lg:max-w-[33rem]">
            <motion.div style={{ ...introFade, pointerEvents: introPE }} className="absolute inset-x-0 bottom-0 lg:inset-y-0 lg:flex lg:flex-col lg:justify-center">
              <div>{intro}</div>
            </motion.div>
            {captions.map((c, i) => <Caption key={i} p={p} r={c.r}>{c.node}</Caption>)}
          </div>
        </div>

        {fonts && (
          <div className="absolute right-4 top-16 sm:right-8 sm:top-auto sm:bottom-8 lg:right-10">
            <SlipLens p={p} fonts={fonts} />
          </div>
        )}
      </div>
    </section>
  );
}
