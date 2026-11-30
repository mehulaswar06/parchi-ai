"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Menu, X } from "lucide-react";
import { BrandMark } from "./BrandMark";

const LINKS = [
  { href: "#how-it-works", label: "How it works" },
  { href: "#for-doctors", label: "For doctors" },
  { href: "#for-patients", label: "For patients" },
  { href: "#our-approach", label: "Our approach" },
];

export function LandingNav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className={`sticky top-0 z-50 transition-colors ${scrolled || open ? "border-b hairline bg-cream/90 backdrop-blur-md" : "bg-transparent"}`}>
      <nav className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-5 py-4 sm:px-8" aria-label="Primary">
        <Link href="/" className="flex items-center gap-2.5" aria-label="Parchi home">
          <BrandMark />
          <span className="font-display text-xl font-semibold tracking-tight text-forest">Parchi</span>
        </Link>
        <ul className="hidden items-center gap-8 text-[15px] text-mute md:flex">
          {LINKS.map((l) => (
            <li key={l.href}><a href={l.href} className="transition hover:text-forest focus-visible:text-forest focus-visible:outline-none">{l.label}</a></li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          <Link href="/dashboard" className="hidden items-center gap-2 rounded-full bg-forest px-5 py-2.5 text-sm font-semibold text-cream transition hover:bg-jade focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-jade/30 sm:inline-flex">
            Experience Parchi <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
          <button className="rounded-full p-2 text-forest md:hidden" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? "Close menu" : "Open menu"}>
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </nav>
      {open && (
        <div id="mobile-menu" className="border-t hairline px-5 pb-6 md:hidden">
          <ul className="flex flex-col py-2 text-lg text-forest">
            {LINKS.map((l) => (
              <li key={l.href}><a href={l.href} onClick={() => setOpen(false)} className="block py-3">{l.label}</a></li>
            ))}
          </ul>
          <Link href="/dashboard" className="flex items-center justify-center gap-2 rounded-full bg-forest px-5 py-3 font-semibold text-cream">
            Experience Parchi <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      )}
    </header>
  );
}
