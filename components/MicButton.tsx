"use client";

import { Mic, MicOff, Square } from "lucide-react";

export function MicButton({
  listening, disabled, level, onClick, size = "lg", label,
}: { listening: boolean; disabled?: boolean; level: number; onClick: () => void; size?: "lg" | "sm"; label?: string }) {
  const dim = size === "lg" ? "h-28 w-28 sm:h-32 sm:w-32" : "h-11 w-11";
  const icon = size === "lg" ? "h-11 w-11" : "h-5 w-5";
  return (
    <div className="flex flex-col items-center gap-3">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-pressed={listening}
        aria-label={label ?? (listening ? "Stop listening" : "Start dictation")}
        className={`relative grid ${dim} place-items-center rounded-full text-white transition focus-visible:outline-none focus-visible:ring-8 focus-visible:ring-emerald-500/25 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none ${
          listening ? "pulse-ring bg-red-600 shadow-xl shadow-red-600/30" : "bg-emerald-600 shadow-xl shadow-emerald-600/30 hover:bg-emerald-700"
        }`}
      >
        <span className="relative z-10">
          {disabled ? <MicOff className={icon} /> : listening ? <Square className={icon} fill="currentColor" /> : <Mic className={icon} />}
        </span>
      </button>
      {size === "lg" && (
        <div className="flex h-6 items-end gap-1" aria-hidden>
          {Array.from({ length: 9 }).map((_, i) => {
            const h = listening ? Math.max(0.12, Math.min(1, level * (1 - Math.abs(i - 4) / 6) + (i % 2) * 0.05)) : 0.12;
            return <span key={i} className={`w-1.5 rounded-full transition-all duration-75 ${listening ? "bg-red-500" : "bg-line"}`} style={{ height: `${h * 100}%` }} />;
          })}
        </div>
      )}
    </div>
  );
}
