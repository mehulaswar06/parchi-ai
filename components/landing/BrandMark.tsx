/** Parchi brand symbol: a folded prescription slip whose lines become a voice waveform. */
export function BrandMark({ className = "h-9 w-9", inverted = false }: { className?: string; inverted?: boolean }) {
  const bg = inverted ? "#F6ECDB" : "#2A1B2D";
  const fg = inverted ? "#2A1B2D" : "#F6ECDB";
  return (
    <svg viewBox="0 0 36 36" className={className} aria-hidden>
      <rect width="36" height="36" rx="10" fill={bg} />
      <path d="M11 7.5h10l5 5V28.5H11z" fill="none" stroke={fg} strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M21 7.5v5h5" fill="none" stroke={fg} strokeWidth="1.8" strokeLinejoin="round" />
      <g stroke="#087569" strokeWidth="2.2" strokeLinecap="round">
        <path d="M14.5 21v2" /><path d="M17.5 18v8" /><path d="M20.5 19.5v5" /><path d="M23.5 21.5v1" />
      </g>
    </svg>
  );
}
