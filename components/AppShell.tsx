"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Activity, BellRing, LayoutDashboard, PlusCircle, ShieldAlert, Users } from "lucide-react";
import type { ReactNode } from "react";
import { DataGate, DataModeBar } from "./DataMode";

const NAV = [
  { href: "/dashboard", label: "Dashboard", short: "Home", icon: LayoutDashboard },
  { href: "/new", label: "New Prescription", short: "New", icon: PlusCircle },
  { href: "/patients", label: "Patients", short: "Patients", icon: Users },
  { href: "/followups", label: "Follow-ups", short: "Follow-ups", icon: BellRing },
  { href: "/activity", label: "Activity", short: "Activity", icon: Activity },
];

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5" aria-label="Parchi — home page">
      <span className="relative grid h-9 w-9 place-items-center rounded-xl bg-teal-900 text-white shadow-sm">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path d="M7 3h7l4 4v14H7z" strokeLinejoin="round" />
          <path d="M14 3v4h4M10 12h5M10 16h3" strokeLinecap="round" />
        </svg>
        <span className="absolute -right-1 -bottom-1 h-3 w-3 rounded-full border-2 border-ivory bg-emerald-400" />
      </span>
      <span className="leading-tight">
        <span className="font-display block text-lg font-bold text-teal-950">Parchi</span>
        <span className="block text-[11px] text-muted">Bolkar likho. Samajhkar lo.</span>
      </span>
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    router.replace("/login");
    router.refresh();
  }
  const active = (href: string) => path.startsWith(href) || (href === "/new" && path.startsWith("/rx"));

  return (
    <div className="min-h-screen pb-24 md:pb-0">
      {/* Persistent, discreet product notice */}
      <div className="no-print border-b border-line bg-ivory-deep/70 text-muted">
        <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-1.5 text-[12px]">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden />
          <p>Parchi is a healthcare documentation prototype. Not for clinical use. <span className="hidden sm:inline">It records the doctor&apos;s words — it does not diagnose or prescribe. Synthetic patients only.</span></p>
        </div>
      </div>

      <header className="no-print sticky top-0 z-30 border-b border-line bg-ivory/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
          <Logo />
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {NAV.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition ${active(href) ? "bg-teal-900 text-white" : "text-teal-900 hover:bg-ivory-deep"}`}
              >
                <Icon className="h-4 w-4" aria-hidden />
                {label}
              </Link>
            ))}
          </nav>
          <Link href="/" className="hidden text-sm font-medium text-muted hover:text-teal-900 lg:inline">About Parchi</Link>
          <button type="button" onClick={logout} className="text-sm font-medium text-muted hover:text-teal-900">Log out</button>
        </div>
      </header>

      <DataModeBar />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:py-8"><DataGate>{children}</DataGate></main>

      <footer className="no-print mx-auto hidden max-w-7xl px-4 pb-8 text-xs text-muted md:block">
        Parchi prototype · synthetic patients only · no messages or calls are ever sent · no raw audio is stored or uploaded.
      </footer>

      {/* Mobile bottom navigation */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-white/95 backdrop-blur md:hidden" aria-label="Main mobile">
        {NAV.map(({ href, short, icon: Icon }) => (
          <Link key={href} href={href} className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium ${active(href) ? "text-emerald-700" : "text-muted"}`}>
            <Icon className={`h-5 w-5 ${active(href) ? "stroke-[2.4]" : ""}`} aria-hidden />
            {short}
          </Link>
        ))}
      </nav>
    </div>
  );
}
