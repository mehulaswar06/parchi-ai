"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Menu, X } from "lucide-react";
import { BrandMark } from "./BrandMark";

const LINKS = [
  { href: "#todays-line", label: "The problem" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#for-patients", label: "For patients" },
  { href: "#our-approach", label: "Our approach" },
];

export function LandingNav() {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 border-b border-kohl/10 bg-paper-deep/95 backdrop-blur-sm">
      <nav className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-5 py-3 sm:px-8" aria-label="Primary">
        <Link href="/" className="flex items-center gap-2.5" aria-label="Parchi home">
          <BrandMark className="h-9 w-9" />
          <span className="font-sign text-[22px] font-bold tracking-tight text-kohl [font-stretch:92%]">Parchi</span>
        </Link>
        <ul className="hidden items-center gap-1 font-sign text-[15px] font-medium text-dusk [font-stretch:92%] md:flex">
          {LINKS.map((l) => (
            <li key={l.href}>
              <a href={l.href} className="group flex items-center gap-2 rounded-full px-3 py-2 transition-colors hover:text-kohl">
                <span className="h-2 w-2 rounded-full border-2 border-dusk transition-colors group-hover:border-peacock group-hover:bg-peacock" aria-hidden />
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          <Link href="/dashboard" className="hidden items-center gap-2 rounded-full bg-peacock px-5 py-2.5 font-sign text-[15px] font-bold text-paper-raised transition-colors hover:bg-peacock-deep [font-stretch:92%] sm:inline-flex">
            Experience Parchi <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
          <button className="grid h-11 w-11 place-items-center rounded-full text-kohl md:hidden" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? "Close menu" : "Open menu"}>
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </nav>
      {open && (
        <div id="mobile-menu" className="border-t border-kohl/10 px-5 pb-6 md:hidden">
          <ul className="flex flex-col py-2 font-sign text-lg text-kohl">
            {LINKS.map((l) => (
              <li key={l.href}><a href={l.href} onClick={() => setOpen(false)} className="flex items-center gap-3 py-3"><span className="h-2.5 w-2.5 rounded-full border-2 border-peacock" aria-hidden />{l.label}</a></li>
            ))}
          </ul>
          <Link href="/dashboard" className="flex items-center justify-center gap-2 rounded-full bg-peacock px-5 py-3 font-sign font-bold text-paper-raised">
            Experience Parchi <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      )}
    </header>
  );
}
