import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "confirm";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-teal-900 text-white hover:bg-teal-800 shadow-sm",
  confirm: "bg-emerald-600 text-white hover:bg-emerald-700 shadow-lg shadow-emerald-600/20",
  secondary: "bg-white text-teal-900 border border-line hover:border-emerald-500 hover:text-emerald-700",
  ghost: "text-teal-900 hover:bg-ivory-deep",
  danger: "bg-white text-red-700 border border-red-200 hover:bg-red-50",
};

const base =
  "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-500/25";

export function Button({ variant = "primary", className = "", ...props }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button {...props} className={`${base} ${VARIANTS[variant]} ${className}`} />;
}

export function LinkButton({ variant = "primary", className = "", ...props }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link {...props} className={`${base} ${VARIANTS[variant]} ${className}`} />;
}

export function Badge({ tone = "neutral", children, className = "" }: { tone?: "neutral" | "green" | "amber" | "red" | "teal"; children: ReactNode; className?: string }) {
  const tones = {
    neutral: "bg-ivory-deep text-muted border-line",
    green: "bg-emerald-50 text-emerald-800 border-emerald-200",
    amber: "bg-amber-50 text-amber-800 border-amber-200",
    red: "bg-red-50 text-red-700 border-red-200",
    teal: "bg-teal-900/5 text-teal-900 border-teal-900/15",
  };
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${tones[tone]} ${className}`}>{children}</span>;
}

export function Card({ className = "", ...props }: ComponentProps<"div">) {
  return <div {...props} className={`card ${className}`} />;
}

export function SectionTitle({ eyebrow, title, action }: { eyebrow?: string; title: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700">{eyebrow}</p>}
        <h2 className="font-display text-xl font-semibold text-teal-950 sm:text-2xl">{title}</h2>
      </div>
      {action}
    </div>
  );
}

export function Label({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <span className="mb-1.5 flex items-baseline justify-between gap-2 text-sm font-medium text-ink">
      {children}
      {hint && <span className="text-xs font-normal text-muted">{hint}</span>}
    </span>
  );
}

export function Empty({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line bg-white/50 px-6 py-10 text-center">
      <div className="rounded-full bg-emerald-50 p-3 text-emerald-700">{icon}</div>
      <p className="font-semibold text-teal-950">{title}</p>
      <p className="max-w-sm text-sm text-muted">{body}</p>
      {action}
    </div>
  );
}

export function Loading({ label = "Loading synthetic records…" }: { label?: string }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-24 animate-pulse rounded-2xl bg-ivory-deep" />
      ))}
    </div>
  );
}

export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
