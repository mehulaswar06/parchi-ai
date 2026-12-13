"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, X } from "lucide-react";

type Route = "today" | "parchi";

type Stop = {
  hi: string;
  en: string;
  note?: string;
  kind?: "origin" | "interchange" | "branches" | "terminus";
};

const TODAY: Stop[] = [
  { hi: "ओपीडी · टोकन", en: "OPD queue", note: "The queue keeps growing", kind: "origin" },
  { hi: "जल्दी में लिखी पर्ची", en: "Written in seconds", note: "Scrawled in a rush. Nobody else can read it." },
  { hi: "केमिस्ट काउंटर", en: "Chemist counter", note: "650 is read as 500. A look-alike strip is handed over." },
  { hi: "घर पर", en: "At home", note: "Before food or after? For how many days?" },
  { hi: "तीसरा दिन", en: "Day three", note: "Doses missed. The fever is still there." },
  { hi: "फॉलो-अप", en: "Follow-up", note: "Line suspended: no one calls back.", kind: "terminus" },
];

const PARCHI: Stop[] = [
  { hi: "ओपीडी · टोकन", en: "OPD queue", note: "Same doctor, same minute", kind: "origin" },
  { hi: "डॉक्टर बोलते हैं", en: "Doctor speaks", note: "Hindi, Marathi, English or a mix" },
  { hi: "ड्राफ्ट, कमियाँ चिह्नित", en: "Draft, gaps flagged", note: "Unverified. A missing dose blocks sign-off." },
  { hi: "डॉक्टर की मंज़ूरी", en: "Doctor approves", note: "Nothing passes unapproved", kind: "interchange" },
  { hi: "मरीज़ की भाषा में", en: "In the patient’s language", kind: "branches" },
  { hi: "कॉल, फॉलो-अप", en: "Call & check-in", note: "Pressing 2 for help alerts the clinic", kind: "terminus" },
];

/** Index of the approval interchange: the Parchi line is dashed (unverified) before it, solid after. */
const GATE = PARCHI.findIndex((s) => s.kind === "interchange");

function StopMark({ stop, route, i, active }: { stop: Stop; route: Route; i: number; active: boolean }) {
  const anim = active ? "stop-in" : "";
  const style = { ["--i" as string]: i } as React.CSSProperties;
  if (stop.kind === "interchange") {
    return (
      <span style={style} className={`${anim} absolute -left-[5px] -top-[5px] z-10 grid h-[34px] w-[34px] place-items-center rounded-full border-[5px] border-peacock bg-paper-raised`}>
        <span className="h-3 w-3 rounded-full bg-paper" />
      </span>
    );
  }
  if (stop.kind === "terminus" && route === "today") {
    return (
      <span style={style} className={`${anim} absolute left-0 top-0 z-10 grid h-6 w-6 place-items-center rounded-[5px] bg-sindoor-deep text-paper-raised`}>
        <X className="h-4 w-4" strokeWidth={3} aria-hidden />
      </span>
    );
  }
  const ring = route === "today" ? "border-sindoor" : "border-peacock";
  const fill = stop.kind === "terminus" ? "bg-peacock" : "bg-paper-raised";
  return <span style={style} className={`${anim} absolute left-0 top-0 z-10 h-6 w-6 rounded-full border-[5px] ${ring} ${fill}`} />;
}

/** The approved prescription branching at 45° into its delivery channels, drawn at trunk weight. */
function Branches() {
  return (
    <svg width="180" height="122" viewBox="0 0 180 122" className="mt-3 overflow-visible" role="img" aria-label="Branches: a phone call on any phone, a printed A5 sheet, and WhatsApp (coming soon)">
      <g fill="none" strokeWidth="8" strokeLinejoin="round" strokeLinecap="round">
        <path d="M12 8 V78 L30 96 H58" stroke="#4b4fc4" strokeDasharray="10 8" />
        <path d="M12 8 L42 38 H58" stroke="#2a1b2d" />
        <path d="M4 8 H58" stroke="#087569" />
      </g>
      <g fontSize="15" fontWeight="600" fill="#2a1b2d">
        <text x="70" y="13">Call, any phone</text>
        <text x="70" y="43">Printed A5</text>
        <text x="70" y="101" fill="#6f5a6d">WhatsApp</text>
        <text x="70" y="119" fill="#6f5a6d" fontWeight="500">(coming soon)</text>
      </g>
    </svg>
  );
}

/** A torn corner of the hurried slip: the handwriting itself, not a description of it. */
function MiniScrawl() {
  return (
    <svg width="168" height="54" viewBox="0 0 168 54" className="mt-2.5 -rotate-[2deg]" role="img" aria-label="A scrap of illegible handwriting">
      <rect x="1" y="1" width="166" height="52" rx="4" fill="#fffdf6" />
      <g fill="none" stroke="#26357d" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 22 q4 -12 8 0 q3 6 6 -4 t7 2 q4 -10 8 0 t6 -2 l4 4 q6 -12 12 -2 t9 -4" />
        <path d="M94 20 q5 -9 10 1 t7 -4 t9 3" />
        <path d="M130 22 h8 m5 0 h8" />
        <path d="M12 42 q5 -10 9 0 t8 -3 q5 8 9 -4 t10 3 q3 -8 7 2" />
        <path d="M82 40 q6 -8 12 1 t10 -3 q8 -10 16 4 t12 -6" />
      </g>
    </svg>
  );
}

function Line({ route, stops, active, playKey }: { route: Route; stops: Stop[]; active: boolean; playKey: number }) {
  const today = route === "today";
  const color = today ? "text-sindoor" : "text-peacock";
  return (
    <div className={`transition-[opacity,filter] duration-500 ${active ? "opacity-100" : "hidden opacity-30 saturate-50 lg:block"}`}>
      <p className="mb-4 flex items-center gap-2.5 font-sign text-[13px] font-semibold uppercase tracking-[0.12em] text-dusk [font-stretch:88%]">
        <span className={`inline-block h-2 w-8 ${color} ${today ? "track-dash-x" : "track-solid"} rounded-full`} aria-hidden />
        {today ? "Today’s line" : "The Parchi line"}
      </p>
      <ol key={playKey} className="grid grid-cols-1 lg:grid-cols-6" aria-label={today ? "A prescription today, stop by stop" : "A prescription with Parchi, stop by stop"}>
        {stops.map((s, i) => {
          const last = i === stops.length - 1;
          const dashed = today || i < GATE;
          const style = { ["--i" as string]: i } as React.CSSProperties;
          return (
            <li key={s.en} className="relative flex gap-4 pb-6 lg:block lg:pb-0 lg:pr-5">
              <div className="relative w-6 shrink-0 lg:h-6 lg:w-auto">
                {!last && (
                  <span
                    style={style}
                    className={`${active && !today ? "draw" : ""} absolute ${color} left-[8px] top-3 h-[calc(100%+24px)] w-2 lg:left-3 lg:right-0 lg:top-2 lg:h-2 lg:w-auto ${dashed ? "track-dash-y lg:track-dash-x" : "track-solid"}`}
                    aria-hidden
                  />
                )}
                <StopMark stop={s} route={route} i={i} active={active} />
              </div>
              <div className="min-w-0 lg:mt-4">
                <p lang="hi" className="font-sign text-[13px] leading-tight text-dusk">{s.hi}</p>
                <p className="mt-0.5 font-sign text-[17px] font-semibold leading-tight text-kohl [font-stretch:92%] lg:text-[18px]">{s.en}</p>
                {s.note && (active || !today) && (
                  today && i > 0 ? (
                    <p style={style} className={`${active ? "notice-flip" : ""} mt-2.5 flex items-start gap-2 rounded-[6px] bg-sindoor-deep px-2.5 py-2 text-[15px] font-semibold leading-snug text-paper-raised`}>
                      <AlertTriangle className="mt-[3px] h-4 w-4 shrink-0" aria-hidden />
                      <span>{s.note}</span>
                    </p>
                  ) : s.kind === "interchange" ? (
                    <p className="mt-2.5 inline-block rounded-[6px] bg-peacock px-2.5 py-2 text-[15px] font-semibold leading-snug text-paper-raised">{s.note}</p>
                  ) : (
                    <p className="mt-1.5 text-[15px] leading-snug text-dusk">{s.note}</p>
                  )
                )}
                {s.kind === "branches" && <Branches />}
                {today && active && i === 1 && <MiniScrawl />}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function HeroLines() {
  const [route, setRoute] = useState<Route>("today");
  const [play, setPlay] = useState(0);
  const touched = useRef(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setRoute("parchi");
      return;
    }
    // Hold today's line long enough to be read; any scroll or click hands control to the visitor.
    const stop = () => { touched.current = true; };
    window.addEventListener("scroll", stop, { once: true, passive: true });
    const t = setTimeout(() => {
      if (!touched.current) { setRoute("parchi"); setPlay((p) => p + 1); }
    }, 11000);
    return () => { clearTimeout(t); window.removeEventListener("scroll", stop); };
  }, []);

  function choose(r: Route) {
    touched.current = true;
    setRoute(r);
    setPlay((p) => p + 1);
  }

  const btn = (r: Route, label: string) => {
    const on = route === r;
    return (
      <button
        type="button"
        onClick={() => choose(r)}
        aria-pressed={on}
        className={`flex items-center gap-2 rounded-full px-4 py-2.5 font-sign text-[15px] font-semibold transition-colors [font-stretch:92%] ${on ? "bg-paper-raised text-kohl" : "text-dusk hover:text-kohl"}`}
      >
        <span className={`inline-block h-1.5 w-5 rounded-full ${r === "today" ? "track-dash-x text-sindoor" : "track-solid text-peacock"}`} aria-hidden />
        {label}
      </button>
    );
  };

  return (
    <section id="two-routes" className="relative scroll-mt-16 border-t border-kohl/10 bg-paper" aria-labelledby="routes-title">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-28">
        <h2 id="routes-title" className="font-sign text-[clamp(2.1rem,4.4vw,3.75rem)] font-bold leading-[1.02] tracking-[-0.015em] text-kohl [font-stretch:88%] [text-wrap:balance]">
          Same patient, same minute. <span className="text-peacock">Two routes home.</span>
        </h2>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-kohl/10 pt-5 lg:mt-12 lg:pt-6">
          <p className="hidden font-sign text-[15px] font-medium text-dusk [font-stretch:92%] sm:block">Switch routes to compare them stop by stop.</p>
          <div role="group" aria-label="Show a route" className="flex rounded-full border border-kohl/15 p-1">
            {btn("today", "Today")}
            {btn("parchi", "With Parchi")}
          </div>
        </div>
        <div className="mt-5 space-y-6 lg:mt-6">
          <Line route="today" stops={TODAY} active={route === "today"} playKey={route === "today" ? play : -1} />
          <Line route="parchi" stops={PARCHI} active={route === "parchi"} playKey={route === "parchi" ? play : -2} />
        </div>
        <p className="mt-8 text-[13px] text-dusk/80">Illustrative route. Token numbers, timings and names are examples.</p>
      </div>
    </section>
  );
}
