import Link from "next/link";
import {
  AlertTriangle, ArrowDown, ArrowRight, BadgeCheck, Check, CheckCircle2, Cloud, Code2, Container, FileText, Languages,
  MessageCircle, Mic, PhoneCall, Play, Server, ShieldCheck, Sparkles, UserRound, Volume2,
} from "lucide-react";
import { BrandMark } from "@/components/landing/BrandMark";
import { LandingNav } from "@/components/landing/LandingNav";

export const metadata = {
  title: "Parchi — The doctor speaks. The patient understands.",
};

const REPO = "https://github.com/mehulaswar06/parchi-ai";

/* ---------------------------------- primitives ---------------------------------- */

function Wave({ bars = 28, tone = "bg-jade", height = "h-10", seed = 3 }: { bars?: number; tone?: string; height?: string; seed?: number }) {
  return (
    <div className={`wave flex items-center gap-[3px] ${height}`} aria-hidden>
      {Array.from({ length: bars }).map((_, i) => (
        <span key={i} className={tone} style={{ height: `${28 + (((i + seed) * 37) % 72)}%`, animationDelay: `${-(i % 7) * 0.13}s` }} />
      ))}
    </div>
  );
}

function Eyebrow({ children, light = false }: { children: React.ReactNode; light?: boolean }) {
  return <p className={`text-[12px] font-semibold uppercase tracking-[0.22em] ${light ? "text-[#7fd3bd]" : "text-jade"}`}>{children}</p>;
}

function H2({ children, light = false, className = "" }: { children: React.ReactNode; light?: boolean; className?: string }) {
  return <h2 className={`font-display text-[clamp(2.1rem,4.6vw,3.9rem)] font-semibold leading-[1.04] tracking-[-0.02em] ${light ? "text-cream" : "text-forest"} ${className}`}>{children}</h2>;
}

function Pill({ children, tone = "sage" }: { children: React.ReactNode; tone?: "sage" | "amber" | "red" | "jade" | "dark" }) {
  const t = {
    sage: "bg-sage text-forest",
    amber: "bg-[#fff4d6] text-[#7a5300]",
    red: "bg-[#fde8e6] text-[#9b2c1f]",
    jade: "bg-jade text-white",
    dark: "bg-white/10 text-cream",
  }[tone];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${t}`}>{children}</span>;
}

function Panel({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return <div className={`rounded-[22px] border hairline bg-white soft-shadow ${className}`}>{children}</div>;
}

/* ---------------------------------- page ---------------------------------- */

export default function Landing() {
  return (
    <div className="landing min-h-screen overflow-x-clip">
      <LandingNav />
      <main>
        <Hero />
        <Problem />
        <Journey />
        <Delivery />
        <Continuity />
        <WhyVoice />
        <Bharat />
        <Safety />
        <Technology />
        <FinalCta />
      </main>
      <Footer />
    </div>
  );
}

/* ---------------------------------- 2. hero ---------------------------------- */

function Hero() {
  return (
    <section className="relative">
      <div className="grain pointer-events-none absolute inset-0 opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" aria-hidden />
      <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 pt-10 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:pb-28 lg:pt-16">
        <div>
          <div className="rise"><Eyebrow>Built for Bharat. Powered by voice.</Eyebrow></div>
          <h1 className="rise rise-2 mt-5 font-display text-[clamp(2.8rem,6.6vw,5.6rem)] font-semibold leading-[0.98] tracking-[-0.03em] text-forest">
            The doctor speaks.
            <br />
            <span className="text-jade">The patient understands.</span>
          </h1>
          <p className="rise rise-3 mt-7 max-w-xl text-lg leading-relaxed text-mute sm:text-xl">
            Parchi transforms a doctor&apos;s spoken instructions into a clear, doctor-approved prescription and understandable audio in the patient&apos;s preferred language.
          </p>
          <div className="rise rise-4 mt-9 flex flex-wrap items-center gap-3">
            <Link href="/dashboard" className="group inline-flex items-center gap-2 rounded-full bg-forest px-7 py-4 text-base font-semibold text-cream shadow-[0_18px_40px_-18px_rgb(16_61_59/0.7)] transition hover:bg-jade focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-jade/30">
              Experience Parchi <ArrowRight className="h-5 w-5 transition group-hover:translate-x-0.5" aria-hidden />
            </Link>
            <a href="#how-it-works" className="inline-flex items-center gap-2 rounded-full border hairline bg-white/60 px-6 py-4 text-base font-semibold text-forest transition hover:bg-white">
              See how it works <ArrowDown className="h-4 w-4" aria-hidden />
            </a>
          </div>
          <p className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-mute">
            <Languages className="h-4 w-4 text-jade" aria-hidden />
            <span className="font-medium text-forest">Hindi</span>·<span className="font-medium text-forest">Marathi</span>·<span className="font-medium text-forest">English</span>·<span className="font-medium text-forest">Hinglish</span>
          </p>
        </div>

        <HeroComposition />
      </div>
    </section>
  );
}

function HeroComposition() {
  return (
    <div className="relative mx-auto w-full max-w-[560px]" aria-label="Illustrative product preview">
      {/* connector */}
      <svg className="pointer-events-none absolute left-[46px] top-[118px] hidden h-[calc(100%-220px)] w-8 sm:block" viewBox="0 0 20 300" preserveAspectRatio="none" aria-hidden>
        <path d="M10 0 V300" stroke="#00866A" strokeWidth="2" fill="none" className="flow-line" opacity="0.5" />
      </svg>

      {/* Card 1 — doctor speaks */}
      <Panel className="rise rise-2 relative p-5 sm:w-[82%]">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-[13px] font-semibold text-forest"><span className="grid h-9 w-9 place-items-center rounded-full bg-forest text-cream"><Mic className="h-4 w-4" /></span>Doctor speaks</span>
          <Pill tone="sage"><span className="h-1.5 w-1.5 rounded-full bg-jade" />Hinglish</Pill>
        </div>
        <div className="mt-4"><Wave bars={34} height="h-9" /></div>
        <p className="mt-3 font-display text-[17px] italic text-forest">&ldquo;Bukhar teen din se hai… Paracetamol 650, din mein teen baar…&rdquo;</p>
      </Panel>

      {/* Card 2 — Parchi understands */}
      <Panel className="rise rise-3 relative mt-4 p-5 sm:ml-[12%]">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-[13px] font-semibold text-forest"><span className="grid h-9 w-9 place-items-center rounded-full bg-sage text-forest"><FileText className="h-4 w-4" /></span>Parchi understands</span>
          <Pill tone="amber">Unverified draft</Pill>
        </div>
        <div className="mt-4 rounded-2xl border hairline">
          <div className="flex items-center justify-between border-b hairline px-4 py-3">
            <div><p className="font-semibold text-forest">Paracetamol</p><p className="text-xs text-mute">650 · Three times a day</p></div>
            <Pill tone="sage"><BadgeCheck className="h-3 w-3" />Catalog match</Pill>
          </div>
          <div className="flex items-center justify-between px-4 py-3 text-sm">
            <span className="text-mute">Dose</span>
            <Pill tone="red"><AlertTriangle className="h-3 w-3" />Missing — doctor to add</Pill>
          </div>
        </div>
        <p className="mt-3 flex items-center gap-2 text-xs font-medium text-forest"><ShieldCheck className="h-4 w-4 text-jade" />Doctor review checkpoint before anything reaches the patient</p>
      </Panel>

      {/* Card 3 — patient listens */}
      <div className="rise rise-4 relative mt-4 rounded-[22px] bg-forest p-5 text-cream shadow-[0_30px_60px_-30px_rgb(16_61_59/0.8)] sm:w-[86%]">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-[13px] font-semibold"><span className="grid h-9 w-9 place-items-center rounded-full bg-jade text-white"><Volume2 className="h-4 w-4" /></span>Patient listens</span>
          <Pill tone="dark">मराठी</Pill>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-cream text-forest"><Play className="h-4 w-4 translate-x-px" /></span>
          <Wave bars={30} tone="bg-[#7fd3bd]" height="h-8" seed={9} />
        </div>
        <p className="mt-3 text-[15px] leading-snug text-cream/90" lang="mr">पहिले औषध: पॅरासिटामॉल… दिवसातून तीन वेळा.</p>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-[#a9d9cb]"><CheckCircle2 className="h-3.5 w-3.5" />Only doctor-approved instructions</p>
      </div>
      <p className="mt-4 text-center text-xs text-mute">Illustrative preview of the product flow.</p>
    </div>
  );
}

/* ---------------------------------- 3. problem ---------------------------------- */

function Problem() {
  const steps = ["Doctor writes", "Patient receives paper", "Patient reaches home", "Patient struggles to remember"];
  return (
    <section className="border-t hairline bg-white">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <div className="reveal max-w-3xl">
          <Eyebrow>The human problem</Eyebrow>
          <H2 className="mt-4">A prescription written.<br /><span className="text-mute">A patient still confused.</span></H2>
        </div>

        <div className="mt-16 grid gap-6 lg:grid-cols-2">
          <Persona
            initial="S" name="Dr. Sharma" role="Doctor at a busy Primary Health Centre"
            quote="Bahut patients hain, type karne ka time nahi hai."
            body="A crowded OPD leaves little time for documentation — and even less for explaining every instruction to every patient."
          />
          <Persona
            initial="S" name="Sunita" role="Patient who prefers Marathi"
            quote="Yeh goli kab leni hai?"
            body="Written instructions in another language, with unfamiliar medical terms, are easy to forget once she is back home."
            dark
          />
        </div>

        <ol className="reveal mt-16 grid gap-3 sm:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s} className="relative rounded-2xl border hairline bg-cream p-5">
              <span className="font-display text-3xl font-semibold text-jade/70">{String(i + 1).padStart(2, "0")}</span>
              <p className={`mt-3 font-medium ${i === 3 ? "text-[#9b2c1f]" : "text-forest"}`}>{s}</p>
              {i < 3 && <ArrowRight className="absolute -right-3 top-1/2 z-10 hidden h-5 w-5 -translate-y-1/2 rounded-full bg-white text-mute sm:block" aria-hidden />}
            </li>
          ))}
        </ol>

        <p className="reveal mx-auto mt-16 max-w-3xl text-center font-display text-[clamp(1.5rem,2.8vw,2.3rem)] leading-snug text-forest">
          The problem is not just writing prescriptions. <span className="text-jade">It is making sure patients understand them.</span>
        </p>
      </div>
    </section>
  );
}

function Persona({ initial, name, role, quote, body, dark = false }: { initial: string; name: string; role: string; quote: string; body: string; dark?: boolean }) {
  return (
    <figure className={`reveal relative overflow-hidden rounded-[28px] p-8 sm:p-10 ${dark ? "bg-forest text-cream" : "border hairline bg-cream text-forest"}`}>
      <div className="flex items-center gap-4">
        <span className={`grid h-14 w-14 place-items-center rounded-full font-display text-2xl font-semibold ${dark ? "bg-jade text-white" : "bg-forest text-cream"}`}>{initial}</span>
        <figcaption>
          <p className="font-display text-2xl font-semibold">{name}</p>
          <p className={`text-sm ${dark ? "text-cream/70" : "text-mute"}`}>{role}</p>
        </figcaption>
      </div>
      <blockquote className="mt-8 font-display text-[clamp(1.6rem,3vw,2.4rem)] leading-tight">&ldquo;{quote}&rdquo;</blockquote>
      <p className={`mt-5 max-w-md leading-relaxed ${dark ? "text-cream/75" : "text-mute"}`}>{body}</p>
      <p className={`mt-6 text-[11px] uppercase tracking-[0.18em] ${dark ? "text-cream/45" : "text-mute/70"}`}>Illustrative persona</p>
    </figure>
  );
}

/* ---------------------------------- 4. journey ---------------------------------- */

function Step({ n, eyebrow, title, children, visual, flip = false }: { n: string; eyebrow: string; title: string; children: React.ReactNode; visual: React.ReactNode; flip?: boolean }) {
  return (
    <div className="reveal grid items-center gap-10 py-14 lg:grid-cols-2 lg:gap-20 lg:py-20">
      <div className={flip ? "lg:order-2" : ""}>
        <div className="flex items-baseline gap-4">
          <span className="font-display text-[clamp(4rem,8vw,7rem)] font-semibold leading-none tracking-[-0.04em] text-jade/25">{n}</span>
          <span className="text-[12px] font-semibold uppercase tracking-[0.22em] text-jade">{eyebrow}</span>
        </div>
        <h3 className="mt-2 font-display text-[clamp(1.8rem,3.2vw,2.7rem)] font-semibold leading-tight text-forest">{title}</h3>
        <div className="mt-5 max-w-lg space-y-3 text-[17px] leading-relaxed text-mute">{children}</div>
      </div>
      <div className={flip ? "lg:order-1" : ""}>{visual}</div>
    </div>
  );
}

function Journey() {
  return (
    <section id="how-it-works" className="scroll-mt-20 bg-cream">
      <div className="mx-auto max-w-7xl px-5 pt-24 sm:px-8 lg:pt-32">
        <div className="reveal max-w-3xl">
          <Eyebrow>The complete product journey</Eyebrow>
          <H2 className="mt-4">One conversation.<br /><span className="text-jade">From consultation to understanding.</span></H2>
        </div>

        <div id="for-doctors" className="scroll-mt-24 divide-y divide-forest/10">
          <Step n="01" eyebrow="Register" title="Patient details, language and consent." visual={<RegisterVisual />}>
            <p>The clinic captures the patient&apos;s name, age and preferred language — Hindi or Marathi.</p>
            <p>Recording consent is a required checkbox. The microphone stays switched off until it is given.</p>
          </Step>

          <Step n="02" eyebrow="Bolo" title="The doctor speaks naturally." flip visual={<BoloVisual />}>
            <p>No forms, no typing. The doctor dictates the way they already talk — in Hindi, Hinglish or English.</p>
            <p>ElevenLabs speech recognition converts the spoken words into text, preserving medicine names and numbers exactly as said.</p>
          </Step>

          <Step n="03" eyebrow="Samjho" title="Parchi structures what was said." visual={<SamjhoVisual />}>
            <p>Google Gemini extracts complaint, medicines, strength, frequency, food timing, duration and follow-up into a structured draft.</p>
            <p><strong className="font-semibold text-forest">Parchi extracts what the doctor said — it does not invent what they didn&apos;t.</strong> Anything missing stays empty and is flagged for the doctor.</p>
          </Step>

          <Step n="04" eyebrow="Verify karo" title="The doctor stays in control." flip visual={<VerifyVisual />}>
            <p>Corrections are spoken too. Parchi shows exactly which field will change — before and after — and waits for the doctor to approve it.</p>
            <p>Nothing is final until the doctor confirms and signs. Any later edit invalidates the confirmation.</p>
            <p className="text-sm text-mute/80">Synthetic documentation example — not a treatment recommendation.</p>
          </Step>

          <Step n="05" eyebrow="Generate" title="A prescription to print. A message to hear." visual={<GenerateVisual />}>
            <p>From the confirmed prescription, Parchi creates a printable A5 prescription and a spoken patient message in Hindi or Marathi.</p>
            <p>Both outputs come only from what the doctor approved — never from the unverified draft.</p>
          </Step>

          <Step n="06" eyebrow="Suno" title="The patient listens — on any phone." flip visual={<SunoVisual />}>
            <p>The same approved instructions can reach patients through the channel that suits them.</p>
            <p><strong className="font-semibold text-forest">WhatsApp</strong> for smartphone users — previewed in the app today, not sent in this prototype. <strong className="font-semibold text-forest">Parchi Suno</strong> for basic phones — a proposed call-in channel.</p>
          </Step>
        </div>
      </div>
    </section>
  );
}

function RegisterVisual() {
  return (
    <Panel className="mx-auto max-w-md p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mute">New patient</p>
      <div className="mt-5 space-y-4">
        <Field label="Name" value="Sunita" />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Age" value="42" />
          <Field label="Sex" value="Female" />
        </div>
        <div>
          <p className="mb-1.5 text-xs text-mute">Preferred language</p>
          <div className="grid grid-cols-2 gap-1 rounded-xl border hairline p-1 text-sm">
            <span className="rounded-lg py-2 text-center text-mute">हिंदी Hindi</span>
            <span className="rounded-lg bg-forest py-2 text-center font-semibold text-cream">मराठी Marathi</span>
          </div>
        </div>
        <div className="flex items-start gap-3 rounded-2xl border border-jade/30 bg-sage/60 p-4">
          <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded bg-jade text-white"><Check className="h-3.5 w-3.5" /></span>
          <p className="text-sm"><span className="font-semibold text-forest">Patient ne recording ke liye haan kaha</span><br /><span className="text-mute">Recording consent — required before the microphone turns on.</span></p>
        </div>
      </div>
    </Panel>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="mb-1.5 text-xs text-mute">{label}</p>
      <p className="rounded-xl border hairline bg-cream/60 px-3 py-2.5 font-medium text-forest">{value}</p>
    </div>
  );
}

function BoloVisual() {
  return (
    <div className="mx-auto max-w-md rounded-[28px] bg-forest p-7 text-cream">
      <div className="flex flex-col items-center">
        <span className="relative grid h-24 w-24 place-items-center rounded-full bg-jade pulse-ring"><Mic className="relative z-10 h-9 w-9 text-white" /></span>
        <div className="mt-6 w-full"><Wave bars={42} tone="bg-[#7fd3bd]" height="h-12" seed={5} /></div>
        <p className="mt-2 text-xs uppercase tracking-[0.2em] text-cream/50">Listening · 0:06</p>
      </div>
      <div className="mt-6 rounded-2xl bg-white/[0.06] p-4">
        <p className="text-[11px] uppercase tracking-[0.18em] text-cream/50">Voice transcription</p>
        <p className="mt-2 text-lg leading-relaxed" lang="hi">बुखार है तीन दिन से पैरासिटामोल 650 दिन में तीन बार</p>
      </div>
    </div>
  );
}

function SamjhoVisual() {
  const rows: [string, string, "ok" | "verify" | "missing"][] = [
    ["Complaint", "Fever for three days", "ok"],
    ["Medicine", "Paracetamol", "ok"],
    ["Strength", "650 — verify unit", "verify"],
    ["Frequency", "Three times daily", "ok"],
    ["Dose", "Missing", "missing"],
    ["Duration", "Missing", "missing"],
  ];
  return (
    <Panel className="mx-auto max-w-md overflow-hidden">
      <div className="flex items-center justify-between border-b border-[#f1d9a6] bg-[#fff8e6] px-6 py-3">
        <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#7a5300]"><AlertTriangle className="h-4 w-4" />Unverified draft</span>
        <span className="font-display text-xl font-bold italic text-jade">℞</span>
      </div>
      <dl className="divide-y hairline">
        {rows.map(([k, v, s]) => (
          <div key={k} className="flex items-center justify-between px-6 py-3.5">
            <dt className="text-sm text-mute">{k}</dt>
            <dd className={`text-right text-[15px] font-medium ${s === "missing" ? "text-[#9b2c1f]" : s === "verify" ? "text-[#7a5300]" : "text-forest"}`}>
              {s === "missing" ? <Pill tone="red"><AlertTriangle className="h-3 w-3" />{v}</Pill> : s === "verify" ? <Pill tone="amber">{v}</Pill> : v}
            </dd>
          </div>
        ))}
      </dl>
      <p className="border-t hairline bg-cream/60 px-6 py-3 text-xs text-mute">2 blockers must be resolved by the doctor before confirmation.</p>
    </Panel>
  );
}

function VerifyVisual() {
  return (
    <div className="mx-auto max-w-md space-y-4">
      <Panel className="p-5">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-mute"><Mic className="h-4 w-4 text-jade" />Doctor says</p>
        <p className="mt-2 font-display text-2xl text-forest">&ldquo;Teen baar nahi, ek baar.&rdquo;</p>
      </Panel>
      <Panel className="p-5">
        <p className="text-sm font-semibold text-forest">Paracetamol · Frequency</p>
        <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <div className="rounded-xl bg-[#fde8e6] px-3 py-2.5 text-sm text-[#9b2c1f] line-through decoration-2">Three times daily</div>
          <ArrowRight className="h-4 w-4 text-mute" aria-hidden />
          <div className="rounded-xl bg-sage px-3 py-2.5 text-sm font-semibold text-forest">Once daily</div>
        </div>
        <p className="mt-3 text-xs text-mute">Only this field changes. Reconfirmation required.</p>
      </Panel>
      <div className="flex items-center gap-3 rounded-[22px] bg-jade px-5 py-4 text-white shadow-[0_20px_40px_-20px_rgb(0_134_106/0.8)]">
        <ShieldCheck className="h-6 w-6 shrink-0" />
        <div><p className="font-semibold">Doctor Confirm &amp; Sign</p><p className="text-xs text-white/80">The checkpoint every prescription must pass</p></div>
      </div>
    </div>
  );
}

function GenerateVisual() {
  return (
    <div className="relative mx-auto grid max-w-lg gap-4 sm:grid-cols-[1fr_1.05fr]">
      <Panel className="relative overflow-hidden p-0">
        <div className="bg-forest px-4 py-3 text-cream"><p className="text-[11px] font-semibold">Primary Health Centre</p><p className="text-[9px] text-cream/60">A5 prescription</p></div>
        <div className="relative space-y-2 px-4 py-4 text-[10px] text-forest">
          <p className="font-semibold">Sunita · 42 · F</p>
          <p className="font-display text-lg font-bold italic text-jade">℞</p>
          <div className="space-y-1.5">
            <div className="h-2 w-[85%] rounded bg-sage" /><div className="h-2 w-[70%] rounded bg-sage" /><div className="h-2 w-[78%] rounded bg-sage" />
          </div>
          <div className="pt-3"><div className="h-px bg-forest/20" /><p className="mt-1.5 text-[9px] text-mute">Confirmed by doctor</p></div>
          <span className="pointer-events-none absolute inset-0 grid -rotate-[28deg] place-items-center font-bold tracking-widest text-[#c0392b]/15">SAMPLE</span>
        </div>
        <p className="flex items-center gap-1.5 border-t hairline px-4 py-2.5 text-xs font-semibold text-forest"><FileText className="h-3.5 w-3.5 text-jade" />Printable PDF</p>
      </Panel>
      <div className="rounded-[22px] bg-forest p-5 text-cream sm:mt-10">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-1.5 text-xs font-semibold"><Volume2 className="h-4 w-4 text-[#7fd3bd]" />Patient voice message</p>
        </div>
        <div className="mt-3 flex gap-1 rounded-full bg-white/10 p-1 text-xs">
          <span className="flex-1 rounded-full py-1.5 text-center text-cream/60">हिंदी</span>
          <span className="flex-1 rounded-full bg-cream py-1.5 text-center font-semibold text-forest">मराठी</span>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-jade"><Play className="h-4 w-4 translate-x-px" /></span>
          <Wave bars={22} tone="bg-[#7fd3bd]" height="h-7" seed={2} />
        </div>
        <p className="mt-3 text-xs text-cream/60">From the confirmed prescription only</p>
      </div>
    </div>
  );
}

function SunoVisual() {
  return (
    <div className="relative mx-auto max-w-md">
      <Panel className="p-5 text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mute">Approved prescription</p>
        <p className="mt-1 font-display text-xl text-forest">One set of instructions</p>
      </Panel>
      <svg viewBox="0 0 200 50" className="mx-auto h-12 w-3/4" aria-hidden>
        <path d="M100 0 V18 Q100 26 90 26 H40 Q30 26 30 36 V50" stroke="#00866A" strokeWidth="1.6" fill="none" className="flow-line" />
        <path d="M100 18 Q100 26 110 26 H160 Q170 26 170 36 V50" stroke="#00866A" strokeWidth="1.6" fill="none" className="flow-line" />
      </svg>
      <div className="grid grid-cols-2 gap-4">
        <Panel className="p-5">
          <MessageCircle className="h-6 w-6 text-jade" />
          <p className="mt-3 font-semibold text-forest">WhatsApp</p>
          <p className="mt-1 text-sm text-mute">Smartphone users</p>
          <span className="mt-3 inline-block"><Pill tone="sage">Preview in app</Pill></span>
        </Panel>
        <div className="rounded-[22px] bg-forest p-5 text-cream">
          <PhoneCall className="h-6 w-6 text-[#7fd3bd]" />
          <p className="mt-3 font-semibold">Parchi Suno</p>
          <p className="mt-1 text-sm text-cream/70">Basic phone users</p>
          <span className="mt-3 inline-block"><Pill tone="dark">Proposed</Pill></span>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------- 5. delivery ---------------------------------- */

function Delivery() {
  return (
    <section id="for-patients" className="scroll-mt-16 bg-forest text-cream">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <div className="reveal mx-auto max-w-3xl text-center">
          <Eyebrow light>Patient delivery</Eyebrow>
          <H2 light className="mt-4">One prescription.<br /><span className="text-[#7fd3bd]">Every kind of phone.</span></H2>
          <p className="mt-6 text-lg text-cream/70">Healthcare accessibility shouldn&apos;t depend on the phone you own.</p>
        </div>

        <div className="mt-20 grid items-start gap-16 lg:grid-cols-2">
          {/* Smartphone */}
          <div className="reveal">
            <Smartphone />
            <div className="mx-auto mt-10 max-w-md">
              <p className="font-display text-2xl font-semibold">Smartphone · WhatsApp</p>
              <p className="mt-3 leading-relaxed text-cream/70">Patients can listen to approved instructions in their preferred language and replay them whenever they need to.</p>
              <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs text-cream/80"><span className="h-1.5 w-1.5 rounded-full bg-[#f5c451]" />Prototype: WhatsApp preview in the app — messages are not sent.</p>
            </div>
          </div>
          {/* Feature phone */}
          <div className="reveal">
            <FeaturePhone />
            <div className="mx-auto mt-10 max-w-md">
              <p className="font-display text-2xl font-semibold">Basic phone · Parchi Suno</p>
              <p className="mt-1 text-[#7fd3bd]">Apni parchi. Apni bhasha mein.</p>
              <ol className="mt-5 space-y-2 text-cream/80">
                {["Call the clinic's Parchi Suno line", "Verify the prescription PIN", "Listen to approved instructions in their language", "Repeat, or request assistance"].map((s, i) => (
                  <li key={s} className="flex gap-3"><span className="font-display text-[#7fd3bd]">{i + 1}.</span>{s}</li>
                ))}
              </ol>
              <div className="mt-5 flex flex-wrap gap-2 text-xs">
                {["No smartphone required", "No mobile internet", "No app installation"].map((t) => <span key={t} className="rounded-full border border-white/15 px-3 py-1.5 text-cream/80">{t}</span>)}
              </div>
              <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs text-cream/80"><span className="h-1.5 w-1.5 rounded-full bg-[#f5c451]" />Proposed channel — not yet built. No phone number is in operation.</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Smartphone() {
  return (
    <div className="mx-auto w-[290px] rounded-[44px] border-[10px] border-[#0a201f] bg-[#efe7dd] shadow-[0_40px_80px_-30px_rgb(0_0_0/0.7)]">
      <div className="flex items-center gap-3 rounded-t-[34px] bg-[#075e54] px-4 pb-3 pt-6 text-white">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-white/20 text-sm font-semibold">P</span>
        <div className="leading-tight"><p className="text-sm font-semibold">PHC — Parchi</p><p className="text-[10px] text-white/70">Prescription instructions</p></div>
      </div>
      <div className="space-y-2.5 p-3 pb-6">
        <div className="max-w-[88%] rounded-xl rounded-tl-none bg-white p-2.5 text-[12px] leading-snug text-slate-800 shadow-sm" lang="mr">
          नमस्कार सुनीता. डॉक्टरांनी तुमच्यासाठी ही औषधे लिहिली आहेत.
          <p className="mt-1 text-right text-[9px] text-slate-400">10:42</p>
        </div>
        <div className="max-w-[88%] rounded-xl rounded-tl-none bg-white p-2.5 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#075e54] text-white"><Play className="h-3.5 w-3.5 translate-x-px" /></span>
            <Wave bars={20} tone="bg-[#075e54]" height="h-6" seed={4} />
          </div>
          <p className="mt-1 text-right text-[9px] text-slate-400">0:31 · मराठी</p>
        </div>
        <div className="flex max-w-[88%] items-center gap-2 rounded-xl rounded-tl-none bg-white p-2.5 shadow-sm">
          <span className="grid h-9 w-8 place-items-center rounded bg-[#fde8e6] text-[9px] font-bold text-[#c0392b]">PDF</span>
          <div className="text-[11px] leading-tight text-slate-700"><p className="font-semibold">Prescription.pdf</p><p className="text-slate-400">A5 · 1 page</p></div>
        </div>
      </div>
    </div>
  );
}

function FeaturePhone() {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
  return (
    <div className="mx-auto w-[230px] rounded-[38px] bg-gradient-to-b from-[#1d2d2c] to-[#0a1514] p-4 shadow-[0_40px_80px_-30px_rgb(0_0_0/0.8)] ring-1 ring-white/10">
      <p className="text-center text-[10px] font-bold tracking-[0.3em] text-[#7fd3bd]">PARCHI SUNO</p>
      <div className="mt-3 rounded-lg bg-[#c9dcb8] p-3 font-mono text-[11px] leading-relaxed text-[#1b2a12] shadow-inner">
        <p className="flex justify-between text-[9px]"><span>▂▄▆</span><span>10:42</span></p>
        <p className="mt-1.5">Prescription PIN</p>
        <p className="text-base tracking-[0.35em]">4 8 2 _</p>
        <p className="mt-1.5 border-t border-[#1b2a12]/25 pt-1.5">1 · Repeat</p>
        <p>2 · Clinic callback</p>
      </div>
      <div className="mt-4 flex justify-between px-2">
        <span className="h-3 w-10 rounded-full bg-[#2f8f4e]" /><span className="h-6 w-6 rounded-full bg-white/10" /><span className="h-3 w-10 rounded-full bg-[#b9473a]" />
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {keys.map((k) => (
          <span key={k} className={`grid h-9 place-items-center rounded-xl text-sm font-semibold ${k === "1" || k === "2" ? "bg-[#7fd3bd] text-forest" : "bg-white/10 text-cream"}`}>{k}</span>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------- 6. continuity ---------------------------------- */

function Continuity() {
  return (
    <section className="bg-cream">
      <div className="mx-auto grid max-w-7xl items-center gap-14 px-5 py-24 sm:px-8 lg:grid-cols-2 lg:py-32">
        <div className="reveal">
          <Eyebrow>Continuity of care</Eyebrow>
          <H2 className="mt-4">The consultation ends.<br /><span className="text-jade">The care doesn&apos;t have to.</span></H2>
          <p className="mt-6 max-w-lg text-lg leading-relaxed text-mute">A short follow-up check asks the patient how they are feeling. Anyone who asks for help is flagged on the clinic dashboard for follow-up.</p>
          <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-sage px-3 py-1.5 text-xs font-medium text-forest"><PhoneCall className="h-3.5 w-3.5" />In the app this is a simulation — no real calls or callbacks are placed.</p>
        </div>
        <div className="reveal grid gap-4 sm:grid-cols-[0.9fr_1.1fr]">
          <div className="rounded-[26px] bg-forest p-6 text-center text-cream">
            <p className="text-[10px] uppercase tracking-[0.2em] text-cream/50">Follow-up check</p>
            <p className="mt-4 font-display text-3xl">&ldquo;Aap theek hain?&rdquo;</p>
            <div className="mt-6 grid gap-2.5 text-left text-sm">
              <span className="flex items-center gap-3 rounded-xl bg-jade px-4 py-3 font-semibold"><span className="font-display text-xl">1</span>Feeling better</span>
              <span className="flex items-center gap-3 rounded-xl bg-[#b9473a] px-4 py-3 font-semibold"><span className="font-display text-xl">2</span>Need assistance</span>
            </div>
          </div>
          <Panel className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mute">Clinic dashboard</p>
            <div className="mt-4 space-y-2.5">
              <div className="flex items-center justify-between rounded-xl border border-[#f3c4bd] bg-[#fdf1ef] px-4 py-3">
                <div><p className="font-semibold text-forest">Sunita</p><p className="text-xs text-[#9b2c1f]">Pressed 2 · needs attention</p></div>
                <Pill tone="red">Needs attention</Pill>
              </div>
              <div className="flex items-center justify-between rounded-xl border hairline px-4 py-3">
                <div><p className="font-semibold text-forest">Ramesh</p><p className="text-xs text-mute">Pressed 1</p></div>
                <Pill tone="sage">Feeling better</Pill>
              </div>
              <div className="flex items-center justify-between rounded-xl border hairline px-4 py-3 opacity-70">
                <div><p className="font-semibold text-forest">Asha</p><p className="text-xs text-mute">Follow-up in 5 days</p></div>
                <Pill tone="sage">Scheduled</Pill>
              </div>
            </div>
            <p className="mt-3 text-[11px] text-mute">Illustrative synthetic patients.</p>
          </Panel>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- 7. why voice ---------------------------------- */

function WhyVoice() {
  return (
    <section id="our-approach" className="scroll-mt-16 border-y hairline bg-white">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <div className="reveal max-w-4xl">
          <Eyebrow>Why voice</Eyebrow>
          <H2 className="mt-4">Remove voice.<br /><span className="text-mute">Parchi loses its purpose.</span></H2>
        </div>
        <div className="mt-16 grid gap-px overflow-hidden rounded-[28px] border hairline bg-forest/10 lg:grid-cols-2">
          <VoiceList title="For the doctor" icon={<Mic className="h-5 w-5" />} items={["Speak instead of type.", "Dictate naturally in Hinglish.", "Correct instructions through speech.", "Remain in control of the prescription."]} />
          <VoiceList title="For the patient" icon={<Volume2 className="h-5 w-5" />} items={["Listen instead of depending entirely on reading.", "Understand regional-language instructions.", "Replay approved instructions.", "Access proposed basic-phone listening."]} />
        </div>
        <p className="reveal mx-auto mt-16 max-w-4xl text-center font-display text-[clamp(1.7rem,3.4vw,2.9rem)] leading-tight text-forest">
          Voice is not an added feature.<br /><span className="text-jade">It is the bridge between the doctor and the patient.</span>
        </p>
      </div>
    </section>
  );
}

function VoiceList({ title, icon, items }: { title: string; icon: React.ReactNode; items: string[] }) {
  return (
    <div className="bg-white p-8 sm:p-12">
      <p className="flex items-center gap-3 text-sm font-semibold uppercase tracking-[0.18em] text-jade"><span className="grid h-10 w-10 place-items-center rounded-full bg-sage text-forest">{icon}</span>{title}</p>
      <ul className="mt-8 space-y-5">
        {items.map((t) => (
          <li key={t} className="flex gap-4 font-display text-[clamp(1.25rem,2vw,1.6rem)] leading-snug text-forest"><Check className="mt-1.5 h-5 w-5 shrink-0 text-jade" />{t}</li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------------------------- 8. bharat ---------------------------------- */

function Bharat() {
  const clinics = ["PHC doctors", "CHC doctors", "Government hospital OPDs", "Rural and semi-urban clinics"];
  const people = ["Patients with limited literacy", "Regional-language speakers", "Elderly patients", "Caregivers", "Patients without smartphones"];
  return (
    <section className="bg-cream">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <div className="reveal grid gap-12 lg:grid-cols-[1fr_1.2fr] lg:items-end">
          <div>
            <Eyebrow>Built for Bharat</Eyebrow>
            <H2 className="mt-4">Designed for the clinics that need it most.</H2>
          </div>
          <p className="max-w-xl text-lg leading-relaxed text-mute lg:justify-self-end">Parchi is designed around the realities of crowded public OPDs: little time per patient, many languages, and patients who may not read the prescription they are handed.</p>
        </div>
        <div className="reveal mt-14 grid gap-6 lg:grid-cols-2">
          <div className="rounded-[28px] border hairline bg-white p-8">
            <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.18em] text-jade"><UserRound className="h-4 w-4" />Who uses it</p>
            <div className="mt-6 flex flex-wrap gap-2.5">{clinics.map((c) => <span key={c} className="rounded-full border hairline bg-cream px-4 py-2.5 font-medium text-forest">{c}</span>)}</div>
          </div>
          <div className="rounded-[28px] bg-sage p-8">
            <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.18em] text-forest"><Volume2 className="h-4 w-4" />Who it helps</p>
            <div className="mt-6 flex flex-wrap gap-2.5">{people.map((c) => <span key={c} className="rounded-full bg-white px-4 py-2.5 font-medium text-forest">{c}</span>)}</div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- 9. safety ---------------------------------- */

function Safety() {
  const flow = ["Doctor speaks", "Unverified AI draft", "Doctor reviews", "Doctor confirms", "Patient receives approved instructions"];
  const guards = [
    ["Recording consent", "The microphone stays off until the patient's consent is recorded."],
    ["Missing information is not guessed", "Doses, durations or timings that weren't said stay empty and block confirmation."],
    ["Unknown names and duplicates are flagged", "Unrecognised medicines are never silently swapped; duplicate ingredients raise an alert."],
    ["No patient output before confirmation", "PDF and audio exist only for the doctor-confirmed version. Any edit invalidates them."],
  ];
  return (
    <section className="bg-white">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <div className="reveal max-w-3xl">
          <Eyebrow>Safety and trust</Eyebrow>
          <H2 className="mt-4">AI documents.<br /><span className="text-jade">The doctor decides.</span></H2>
        </div>
        <ol className="reveal mt-14 flex flex-col gap-3 lg:flex-row lg:items-stretch">
          {flow.map((f, i) => (
            <li key={f} className={`flex flex-1 items-center gap-3 rounded-2xl px-5 py-4 ${i === 3 ? "bg-forest text-cream" : i === 1 ? "bg-[#fff8e6] text-[#7a5300]" : "border hairline bg-cream text-forest"}`}>
              <span className="font-display text-lg opacity-60">{i + 1}</span><span className="font-semibold leading-tight">{f}</span>
            </li>
          ))}
        </ol>
        <div className="reveal mt-10 grid gap-px overflow-hidden rounded-[28px] border hairline bg-forest/10 sm:grid-cols-2 lg:grid-cols-4">
          {guards.map(([t, d], i) => (
            <div key={t} className="bg-white p-7">
              <span className="font-display text-4xl font-semibold text-jade/30">{String(i + 1).padStart(2, "0")}</span>
              <p className="mt-4 font-semibold text-forest">{t}</p>
              <p className="mt-2 text-sm leading-relaxed text-mute">{d}</p>
            </div>
          ))}
        </div>
        <div className="reveal mt-10 flex flex-col items-start justify-between gap-4 rounded-2xl border hairline bg-cream px-6 py-5 sm:flex-row sm:items-center">
          <p className="max-w-2xl text-forest">Parchi never independently diagnoses, recommends treatment or prescribes medicines.</p>
          <span className="inline-flex shrink-0 items-center gap-2 text-sm font-medium text-mute"><ShieldCheck className="h-4 w-4 text-jade" />Healthcare documentation prototype. Not for clinical use.</span>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- 10. technology ---------------------------------- */

function Technology() {
  const tech = [
    { icon: <Mic className="h-5 w-5" />, name: "ElevenLabs", what: "Speech recognition and multilingual patient audio" },
    { icon: <Sparkles className="h-5 w-5" />, name: "Google Gemini", what: "Structured prescription extraction and corrections" },
    { icon: <Server className="h-5 w-5" />, name: "Next.js", what: "Responsive web application" },
    { icon: <Container className="h-5 w-5" />, name: "Docker", what: "Reproducible startup without secret keys" },
    { icon: <Cloud className="h-5 w-5" />, name: "Google Cloud Run", what: "Live application hosting" },
  ];
  return (
    <section className="border-t hairline bg-cream">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-28">
        <div className="reveal grid gap-10 lg:grid-cols-[1fr_1fr] lg:items-end">
          <div>
            <Eyebrow>Technology and resilience</Eyebrow>
            <H2 className="mt-4">Built with AI.<br /><span className="text-jade">Designed to survive without it.</span></H2>
          </div>
          <p className="max-w-xl text-lg leading-relaxed text-mute">Parchi starts without any API keys. The sample dictation, typed transcripts, the offline draft parser, doctor review, the PDF and a device-voice fallback keep working when cloud AI is unavailable — with less multilingual understanding than the AI path.</p>
        </div>
        <ul className="reveal mt-14 grid gap-px overflow-hidden rounded-[24px] border hairline bg-forest/10 sm:grid-cols-2 lg:grid-cols-5">
          {tech.map((t) => (
            <li key={t.name} className="bg-white p-6 transition hover:bg-sage/40">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-sage text-forest">{t.icon}</span>
              <p className="mt-4 font-semibold text-forest">{t.name}</p>
              <p className="mt-1 text-sm leading-relaxed text-mute">{t.what}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ---------------------------------- 11. final CTA + footer ---------------------------------- */

function FinalCta() {
  return (
    <section className="relative overflow-hidden bg-forest text-cream">
      <div className="pointer-events-none absolute -right-40 -top-40 h-[480px] w-[480px] rounded-full border border-white/5" aria-hidden />
      <div className="pointer-events-none absolute -right-20 -top-20 h-[320px] w-[320px] rounded-full border border-white/5" aria-hidden />
      <div className="relative mx-auto max-w-7xl px-5 py-28 sm:px-8 lg:py-36">
        <h2 className="reveal max-w-5xl font-display text-[clamp(2.4rem,5.6vw,4.8rem)] font-semibold leading-[1.02] tracking-[-0.025em]">
          The doctor shouldn&apos;t have to type.<br /><span className="text-[#7fd3bd]">The patient shouldn&apos;t have to read.</span>
        </h2>
        <p className="mt-8 font-display text-2xl italic text-cream/70">Bolkar likho. Samajhkar lo.</p>
        <div className="mt-12 flex flex-wrap gap-3">
          <Link href="/dashboard" className="group inline-flex items-center gap-2 rounded-full bg-cream px-8 py-4 text-base font-semibold text-forest transition hover:bg-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#7fd3bd]/40">
            Experience Parchi <ArrowRight className="h-5 w-5 transition group-hover:translate-x-0.5" aria-hidden />
          </Link>
          <a href="#how-it-works" className="inline-flex items-center gap-2 rounded-full border border-white/20 px-7 py-4 text-base font-semibold text-cream transition hover:bg-white/10">See how it works</a>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="bg-forest-deep text-cream/70">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-10 sm:px-8 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <BrandMark inverted className="h-8 w-8" />
          <div>
            <p className="font-display text-lg font-semibold text-cream">Parchi</p>
            <p className="text-xs">Built for the Scaler × Wispr Flow Hackathon.</p>
          </div>
        </div>
        <p className="text-xs md:max-w-sm md:text-center">Healthcare documentation prototype using synthetic data. Not for clinical use. Parchi does not diagnose or prescribe.</p>
        <a href={REPO} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-medium text-cream hover:text-[#7fd3bd]"><Code2 className="h-4 w-4" />GitHub repository</a>
      </div>
    </footer>
  );
}
