"use client";

import { useEffect, useState } from "react";

/** Fixed three-digit positions; each changed digit rolls in as its own physical event. */
function Digits({ value, label }: { value: number; label: string }) {
  const s = String(value).padStart(3, "0");
  return (
    <span aria-label={`${label} ${value}`} className="tnum inline-flex">
      {s.split("").map((d, i) => (
        <span key={`${i}-${d}`} className="led-digit inline-block w-[0.72em] text-center" aria-hidden>{d}</span>
      ))}
    </span>
  );
}

/** The OPD token board: the queue the doctor is working through. Illustrative. */
export function LedBoard() {
  const [token, setToken] = useState(118);
  const [waiting, setWaiting] = useState(142);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let n = 0;
    const t = setInterval(() => {
      n += 1;
      setToken((v) => (v >= 999 ? 1 : v + 1));
      // the queue grows faster than it moves
      setWaiting((w) => w - 1 + (n % 2 === 0 ? 2 : 1));
    }, 3200);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="led-panel font-led led-glow flex items-center justify-between gap-4 overflow-hidden rounded-[10px] border border-kohl/10 px-4 py-2.5 text-haldi sm:px-6" role="img" aria-label={`Illustrative OPD token board: now calling token ${token}, ${waiting} patients waiting`}>
      <span className="hidden text-[15px] font-[900] tracking-[0.14em] sm:inline">OPD 3</span>
      <span className="flex items-baseline gap-3 text-[15px] font-[900] tracking-[0.14em] sm:text-lg">
        <span className="opacity-70">NOW</span>
        <span className="text-[26px] leading-none sm:text-[30px]"><Digits value={token} label="Token" /></span>
      </span>
      <span className="flex items-baseline gap-3 text-[15px] font-[900] tracking-[0.14em] sm:text-lg">
        <span className="text-[26px] leading-none sm:text-[30px]"><Digits value={waiting} label="Waiting" /></span>
        <span className="opacity-70">WAITING</span>
      </span>
    </div>
  );
}
