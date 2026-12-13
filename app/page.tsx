import Link from "next/link";
import {
  AlertTriangle, ArrowRight, BadgeCheck, Check, Cloud, Code2, Container, FileText,
  MessageCircle, Mic, Signal, X, PhoneCall, Play, Server, ShieldCheck, Sparkles, Volume2,
} from "lucide-react";
import { BrandMark } from "@/components/landing/BrandMark";
import { LandingNav } from "@/components/landing/LandingNav";
import { HeroLines } from "@/components/landing/HeroLines";
import { PrescriptionStory } from "@/components/landing/story/PrescriptionStory";
import { handFace, ledFace, signFace, textFace } from "./landing-fonts";

export const metadata = {
  title: "Parchi — The doctor speaks. The patient understands.",
};

const REPO = "https://github.com/mehulaswar06/parchi-ai";

/* ---------------------------------- primitives ---------------------------------- */

type Tone = "today" | "parchi" | "cobalt";
const TONE_TEXT: Record<Tone, string> = { today: "text-sindoor", parchi: "text-peacock", cobalt: "text-neel" };

/** A section heading set like a line's name board: a stub of the line, then the words. */
function LineHeading({ tone, children, light = false, id }: { tone: Tone; children: React.ReactNode; light?: boolean; id?: string }) {
  return (
    <h2 id={id} className={`flex items-start gap-4 font-sign text-[clamp(2.1rem,4.4vw,3.75rem)] font-bold leading-[1.02] tracking-[-0.015em] [font-stretch:88%] [text-wrap:balance] ${light ? "text-kohl" : "text-kohl"}`}>
      <span className={`mt-[0.42em] inline-block h-2.5 w-10 shrink-0 rounded-full sm:w-14 ${TONE_TEXT[tone]} ${tone === "today" ? "track-dash-x" : "track-solid"}`} aria-hidden />
      <span>{children}</span>
    </h2>
  );
}

function Wave({ bars = 28, tone = "bg-peacock", height = "h-10", seed = 3 }: { bars?: number; tone?: string; height?: string; seed?: number }) {
  return (
    <div className={`wave flex items-center gap-[3px] ${height}`} aria-hidden>
      {Array.from({ length: bars }).map((_, i) => (
        <span key={i} className={tone} style={{ height: `${28 + (((i + seed) * 37) % 72)}%`, animationDelay: `${-(i % 7) * 0.13}s` }} />
      ))}
    </div>
  );
}

/** Signage tag: condensed caps on a flat plate. */
function Tag({ children, tone = "plain" }: { children: React.ReactNode; tone?: "plain" | "signal" | "parchi" | "led" | "ghost" }) {
  const t = {
    plain: "bg-paper-deep text-kohl",
    signal: "bg-sindoor-deep text-paper-raised",
    parchi: "bg-peacock text-paper-raised",
    led: "bg-haldi text-kohl",
    ghost: "border border-kohl/20 text-kohl",
  }[tone];
  return <span className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-1 font-sign text-[12px] font-semibold uppercase leading-none tracking-[0.05em] [font-stretch:90%] ${t}`}>{children}</span>;
}

/** Porcelain plate laid on enamel. Depth comes from overlap, never from soft shadow. */
function Plate({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return <div className={`rounded-[14px] bg-paper-raised text-kohl ${className}`}>{children}</div>;
}

/** Station name board: Devanagari over English, as on Indian metro and hospital signs. */
function StationName({ hi, en, light = false }: { hi: string; en: string; light?: boolean }) {
  return (
    <h3>
      <span lang="hi" className={`block font-sign text-[15px] font-medium leading-tight ${light ? "text-dusk" : "text-dusk"}`}>{hi}</span>
      <span className={`mt-1 block font-sign text-[clamp(1.6rem,2.6vw,2.2rem)] font-bold leading-[1.05] [font-stretch:90%] ${light ? "text-kohl" : "text-kohl"}`}>{en}</span>
    </h3>
  );
}

/** A vertical run of the line with one stop on it. */
function Track({ tone, kind = "stop", last = false }: { tone: Tone; kind?: "stop" | "interchange" | "suspended" | "terminus"; last?: boolean }) {
  const dashed = tone === "today";
  return (
    <div className="relative w-9 shrink-0" aria-hidden>
      {!last && <span className={`absolute left-[14px] top-4 h-[calc(100%+3.5rem)] w-2 ${TONE_TEXT[tone]} ${dashed ? "track-dash-y" : "track-solid"}`} />}
      {kind === "interchange" ? (
        <span className="absolute left-0 top-0 grid h-9 w-9 place-items-center rounded-full border-[6px] border-peacock bg-paper-raised"><span className="h-3 w-3 rounded-full bg-paper" /></span>
      ) : kind === "suspended" ? (
        <span className="absolute left-[3px] top-1 grid h-[30px] w-[30px] place-items-center rounded-[6px] bg-sindoor-deep text-paper-raised"><X className="h-5 w-5" strokeWidth={3} /></span>
      ) : (
        <span className={`absolute left-[5px] top-1 h-[26px] w-[26px] rounded-full border-[6px] ${tone === "today" ? "border-sindoor" : tone === "cobalt" ? "border-neel" : "border-peacock"} ${kind === "terminus" ? "bg-peacock" : "bg-paper-raised"}`} />
      )}
    </div>
  );
}

/* ---------------------------------- page ---------------------------------- */

export default function Landing() {
  return (
    <div className={`${signFace.variable} ${textFace.variable} ${ledFace.variable} ${handFace.variable} landing min-h-screen overflow-x-clip`}>
      <LandingNav />
      <main>
        <PrescriptionStory />
        <HeroLines />
        <TodaysLine />
        <ParchiLine />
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

/* ---------------------------------- today's line ---------------------------------- */

function Scrawl() {
  return (
    <figure className="w-full max-w-[340px] -rotate-[1.5deg]">
      <svg viewBox="0 0 320 210" className="w-full" role="img" aria-label="A hurried handwritten prescription slip that cannot be read">
        <rect x="1" y="1" width="318" height="208" rx="6" fill="#fffdf6" stroke="#d9d2c0" />
        <line x1="16" y1="44" x2="304" y2="44" stroke="#c8c0aa" strokeWidth="1" />
        <text x="18" y="32" fontFamily="var(--nf-sign)" fontSize="20" fontWeight="700" fill="#26357d">℞</text>
        <path d="M44 30 q6 -14 12 -2 t10 -4 t9 6 t12 -10 t8 8 q6 6 14 -8 t10 4" fill="none" stroke="#26357d" strokeWidth="1.8" strokeLinecap="round" />
        <g fill="none" stroke="#26357d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 74 q4 -16 10 0 q3 8 8 -6 t9 2 q5 -12 11 0 t7 -2 l6 6 q8 -18 16 -2 t12 -6 t10 6 q4 6 12 -10" />
          <path d="M150 70 q6 -12 12 2 t8 -6 t12 4" />
          <path d="M206 72 l10 0 m6 0 l10 0 m6 0 l10 0" />
          <path d="M26 112 q5 -14 12 -1 t9 -5 q6 10 12 -6 t14 4 q4 -10 10 2 t10 -4 l8 4 q6 -12 12 0" />
          <path d="M168 108 q6 -10 12 2 q4 -8 10 -2" />
          <path d="M214 110 q10 -6 20 0 t20 -2" />
          <path d="M30 150 q8 -14 14 0 t12 -4 t10 4 q6 -12 14 -2 t10 0" />
          <path d="M150 148 q8 -10 16 0 t14 -4 t12 6" />
          <path d="M210 182 q16 -22 34 -4 t30 -10 q10 -4 20 8" />
        </g>
      </svg>
      <figcaption className="mt-2 text-[13px] text-dusk">Illustration.</figcaption>
    </figure>
  );
}

function Quote({ who, role, text, dark = false }: { who: string; role: string; text: string; dark?: boolean }) {
  return (
    <figure className={`max-w-md rounded-[14px] p-6 sm:p-7 ${dark ? "bg-paper text-kohl" : "bg-paper-deep text-kohl"}`}>
      <blockquote className="font-sign text-[clamp(1.5rem,2.6vw,2rem)] font-semibold leading-tight [font-stretch:92%]">&ldquo;{text}&rdquo;</blockquote>
      <figcaption className={`mt-4 text-[15px] ${dark ? "text-dusk" : "text-dusk"}`}><span className="font-semibold">{who}</span>, {role}. <span className="opacity-80">Composite persona.</span></figcaption>
    </figure>
  );
}

function TodaysLine() {
  const stops: { hi: string; en: string; tag: string; body: React.ReactNode; art: React.ReactNode; kind?: "suspended" }[] = [
    {
      hi: "ओपीडी की कतार", en: "The OPD queue", tag: "Overcrowded",
      body: <>A doctor at a PHC, CHC or district-hospital OPD may see 80–150 patients a day. Typing into an EMR costs time the doctor doesn&apos;t have, and explaining every instruction to every patient costs more.</>,
      art: <Quote who="Dr. Sharma" role="doctor at a busy Primary Health Centre" text="Bahut patients hain, type karne ka time nahi hai." dark />,
    },
    {
      hi: "जल्दी में लिखी पर्ची", en: "Written in seconds", tag: "Illegible",
      body: <>So the prescription is handwritten in a rush. Medicine names run together, and the dose, the timing and the duration end up as a few strokes of the pen.</>,
      art: <Scrawl />,
    },
    {
      hi: "केमिस्ट काउंटर", en: "Read by someone else", tag: "Misread",
      body: <>At the chemist, someone else has to decode that slip. A guess at a look-alike name, or at a different strength, can reach the patient without anyone noticing.</>,
      art: (
        <div className="w-full max-w-sm rounded-[14px] bg-paper-deep p-5">
          <div className="flex flex-wrap items-center gap-2 font-sign text-xl font-bold text-kohl [font-stretch:90%]">
            Tab. P<span className="tracking-[-0.1em] text-dusk">~~~</span>l
            <span className="rounded-[4px] border-2 border-dashed border-sindoor px-2 text-sindoor">650?</span>
            <span className="rounded-[4px] border-2 border-dashed border-sindoor px-2 text-sindoor">500?</span>
          </div>
          <p className="mt-3 text-[15px] text-dusk">Dose pattern: <span className="font-semibold text-kohl">1 – ? – 1</span>. Days: <span className="font-semibold text-kohl">?</span></p>
        </div>
      ),
    },
    {
      hi: "घर पर", en: "Back at home", tag: "Forgotten",
      body: <>Many patients don&apos;t read English. Once home, what the doctor said is gone: how many tablets, when, before food or after, and for how many days.</>,
      art: <Quote who="Sunita" role="a patient who prefers Marathi" text="Yeh goli kab leni hai?" />,
    },
    {
      hi: "कोई फॉलो-अप नहीं", en: "No one checks back", tag: "Line suspended", kind: "suspended",
      body: <>Doses are missed or taken wrong, and the patient doesn&apos;t get better. The clinic only finds out at the next visit, if there is one.</>,
      art: (
        <div className="w-full max-w-sm rounded-[14px] bg-sindoor-deep p-6 text-paper-raised">
          <p className="font-sign text-[clamp(1.6rem,2.8vw,2.2rem)] font-bold leading-[1.05] [font-stretch:88%]">Line suspended between clinic and home.</p>
        </div>
      ),
    },
  ];
  return (
    <section id="todays-line" className="scroll-mt-16 bg-paper-raised text-kohl">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <div className="reveal max-w-4xl">
          <LineHeading tone="today">A prescription written. <span className="text-dusk">A patient still confused.</span></LineHeading>
        </div>
        <ol className="mt-16 space-y-14 lg:mt-20">
          {stops.map((s, i) => (
            <li key={s.en} className="reveal flex gap-5 sm:gap-8">
              <Track tone="today" kind={s.kind ?? "stop"} last={i === stops.length - 1} />
              <div className="grid flex-1 gap-6 lg:grid-cols-[1fr_1fr] lg:gap-16">
                <div>
                  <StationName hi={s.hi} en={s.en} />
                  <p className="mt-3"><Tag tone="signal">{s.tag}</Tag></p>
                  <p className="mt-4 max-w-[52ch] text-[17px] leading-relaxed text-dusk sm:text-lg">{s.body}</p>
                </div>
                <div className="flex lg:justify-end">{s.art}</div>
              </div>
            </li>
          ))}
        </ol>
        <p className="reveal mx-auto mt-24 max-w-3xl text-center font-sign text-[clamp(1.6rem,3vw,2.5rem)] font-semibold leading-[1.15] [font-stretch:92%] [text-wrap:balance]">
          The problem is not just writing prescriptions. <span className="text-peacock-deep">It is making sure patients understand them.</span>
        </p>
      </div>
    </section>
  );
}

/* ---------------------------------- the parchi line ---------------------------------- */

function ParchiLine() {
  const stops: { hi: string; en: string; body: React.ReactNode; visual: React.ReactNode; kind?: "interchange" | "terminus" }[] = [
    {
      hi: "दर्ज करो", en: "Patient details, language and consent.", visual: <RegisterVisual />,
      body: <><p>The clinic captures the patient&apos;s name, age and preferred language: Hindi or Marathi.</p><p>Recording consent is a required checkbox. The microphone stays switched off until it is given.</p></>,
    },
    {
      hi: "बोलो", en: "The doctor speaks naturally.", visual: <BoloVisual />,
      body: <><p>No forms, no typing. The doctor dictates the way they already talk: in Hindi, Hinglish or English.</p><p>ElevenLabs speech recognition converts the spoken words into text, preserving medicine names and numbers exactly as said.</p></>,
    },
    {
      hi: "समझो", en: "Parchi structures what was said.", visual: <SamjhoVisual />,
      body: <><p>Google Gemini extracts complaint, medicines, strength, frequency, food timing, duration and follow-up into a structured draft.</p><p><strong className="font-semibold text-kohl">Parchi extracts what the doctor said. It does not invent what they didn&apos;t.</strong> Anything missing stays empty and is flagged for the doctor.</p></>,
    },
    {
      hi: "जाँच करो", en: "The doctor stays in control.", visual: <VerifyVisual />, kind: "interchange",
      body: <><p>Corrections are spoken too. Parchi shows exactly which field will change, before and after, and waits for the doctor to approve it.</p><p>Nothing is final until the doctor confirms and signs. Any later edit invalidates the confirmation.</p><p className="text-[15px] text-dusk/85">An example to show the flow, not a treatment recommendation.</p></>,
    },
    {
      hi: "बनाओ", en: "A prescription to print. A message to hear.", visual: <GenerateVisual />,
      body: <><p>From the confirmed prescription, Parchi creates a printable A5 prescription and a spoken patient message in Hindi or Marathi.</p><p>Both outputs come only from what the doctor approved, never from the unverified draft.</p></>,
    },
    {
      hi: "सुनो", en: "The patient listens, in their own language.", visual: <SunoVisual />, kind: "terminus",
      body: <><p>The same approved instructions can reach patients through the channel that suits them.</p><p><strong className="font-semibold text-kohl">Parchi Suno</strong> calls any phone, even a basic one, and plays the instructions after the patient enters their PIN. <strong className="font-semibold text-kohl">WhatsApp</strong> for smartphones is coming soon.</p></>,
    },
  ];
  return (
    <section id="how-it-works" className="scroll-mt-16 bg-paper">
      <div id="for-doctors" className="mx-auto max-w-7xl scroll-mt-16 px-5 py-24 sm:px-8 lg:py-32">
        <div className="reveal max-w-4xl">
          <LineHeading tone="parchi" light>One conversation. <span className="text-peacock">From consultation to understanding.</span></LineHeading>
        </div>
        <ol className="mt-16 space-y-14 lg:mt-20">
          {stops.map((s, i) => (
            <li key={s.en} className="reveal flex gap-5 sm:gap-8">
              <Track tone="parchi" kind={s.kind ?? "stop"} last={i === stops.length - 1} />
              <div className="grid flex-1 items-start gap-8 lg:grid-cols-[1fr_1fr] lg:gap-16">
                <div>
                  <StationName hi={s.hi} en={s.en} light />
                  {s.kind === "interchange" && <p className="mt-3"><Tag tone="parchi">Interchange: the doctor&apos;s approval</Tag></p>}
                  <div className="mt-4 max-w-[52ch] space-y-3 text-[17px] leading-relaxed text-dusk sm:text-lg">{s.body}</div>
                </div>
                <div>{s.visual}</div>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="mb-1.5 text-[13px] text-dusk">{label}</p>
      <p className="rounded-[8px] border border-paper-deep bg-white px-3 py-2.5 font-medium text-kohl">{value}</p>
    </div>
  );
}

function RegisterVisual() {
  return (
    <Plate className="max-w-md p-6">
      <p className="font-sign text-[13px] font-semibold uppercase tracking-[0.1em] text-dusk [font-stretch:90%]">New patient</p>
      <div className="mt-5 space-y-4">
        <Field label="Name" value="Sunita" />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Age" value="42" />
          <Field label="Sex" value="Female" />
        </div>
        <div>
          <p className="mb-1.5 text-[13px] text-dusk">Preferred language</p>
          <div className="grid grid-cols-2 gap-1 rounded-[10px] border border-paper-deep bg-white p-1 text-sm">
            <span className="rounded-[7px] py-2 text-center text-dusk">हिंदी Hindi</span>
            <span className="rounded-[7px] bg-paper py-2 text-center font-semibold text-kohl">मराठी Marathi</span>
          </div>
        </div>
        <div className="flex items-start gap-3 rounded-[10px] border border-peacock/40 bg-peacock/10 p-4">
          <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-[4px] bg-peacock-deep text-white"><Check className="h-3.5 w-3.5" /></span>
          <p className="text-sm"><span className="font-semibold text-kohl">Patient ne recording ke liye haan kaha</span><br /><span className="text-dusk">Recording consent, required before the microphone turns on.</span></p>
        </div>
      </div>
    </Plate>
  );
}

function BoloVisual() {
  return (
    <div className="max-w-md rounded-[14px] border border-kohl/10 bg-paper-raised p-7">
      <div className="flex flex-col items-center">
        <span className="relative grid h-24 w-24 place-items-center rounded-full bg-peacock pulse-ring"><Mic className="relative z-10 h-9 w-9 text-kohl" /></span>
        <div className="mt-6 w-full"><Wave bars={42} height="h-12" seed={5} /></div>
        <p className="tnum mt-2 font-sign text-[13px] font-semibold uppercase tracking-[0.14em] text-dusk [font-stretch:90%]">Listening · 0:06</p>
      </div>
      <div className="mt-6 rounded-[10px] bg-paper p-4">
        <p className="font-sign text-[12px] font-semibold uppercase tracking-[0.12em] text-dusk [font-stretch:90%]">Voice transcription</p>
        <p className="mt-2 text-lg leading-relaxed text-kohl" lang="hi">बुखार है तीन दिन से पैरासिटामोल 650 दिन में तीन बार</p>
      </div>
    </div>
  );
}

function SamjhoVisual() {
  const rows: [string, string, "ok" | "verify" | "missing"][] = [
    ["Complaint", "Fever for three days", "ok"],
    ["Medicine", "Paracetamol", "ok"],
    ["Strength", "650, verify unit", "verify"],
    ["Frequency", "Three times daily", "ok"],
    ["Dose", "Missing", "missing"],
    ["Duration", "Missing", "missing"],
  ];
  return (
    <Plate className="max-w-md overflow-hidden">
      <div className="flex items-center justify-between border-b-2 border-dashed border-haldi/70 bg-haldi/15 px-6 py-3">
        <span className="flex items-center gap-2 font-sign text-[13px] font-bold uppercase tracking-[0.08em] text-[#6b4a00] [font-stretch:90%]"><AlertTriangle className="h-4 w-4" />Unverified draft</span>
        <span className="font-sign text-xl font-bold text-peacock-deep">℞</span>
      </div>
      <dl className="divide-y divide-paper-deep">
        {rows.map(([k, v, s]) => (
          <div key={k} className="flex items-center justify-between px-6 py-3.5">
            <dt className="text-sm text-dusk">{k}</dt>
            <dd className="text-right text-[15px] font-medium text-kohl">
              {s === "missing" ? <Tag tone="signal"><AlertTriangle className="h-3 w-3" />{v}</Tag> : s === "verify" ? <Tag tone="led">{v}</Tag> : v}
            </dd>
          </div>
        ))}
      </dl>
      <p className="border-t border-paper-deep bg-paper-deep/60 px-6 py-3 text-[13px] text-dusk">2 blockers must be resolved by the doctor before confirmation.</p>
    </Plate>
  );
}

function VerifyVisual() {
  return (
    <div className="max-w-md">
      <Plate className="p-5">
        <p className="flex items-center gap-3 font-sign text-2xl font-semibold text-kohl [font-stretch:92%]"><Mic className="h-5 w-5 shrink-0 text-peacock-deep" aria-label="The doctor says" />&ldquo;Teen baar nahi, ek baar.&rdquo;</p>
      </Plate>
      <Plate className="relative -mt-2 ml-6 border-4 border-kohl p-5">
        <p className="text-sm font-semibold text-kohl">Paracetamol · Frequency</p>
        <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <div className="rounded-[8px] bg-sindoor/10 px-3 py-2.5 text-sm text-sindoor-deep line-through decoration-2">Three times daily</div>
          <ArrowRight className="h-4 w-4 text-dusk" aria-hidden />
          <div className="rounded-[8px] bg-peacock/15 px-3 py-2.5 text-sm font-semibold text-kohl">Once daily</div>
        </div>
        <p className="mt-3 text-[13px] text-dusk">Only this field changes. Reconfirmation required.</p>
      </Plate>
      <div className="relative -mt-2 ml-12 flex items-center gap-3 rounded-[14px] border-4 border-kohl bg-peacock px-5 py-4 text-paper-raised">
        <ShieldCheck className="h-6 w-6 shrink-0" />
        <div><p className="font-sign text-lg font-bold [font-stretch:92%]">Doctor Confirm &amp; Sign</p><p className="text-[13px]">The checkpoint every prescription must pass</p></div>
      </div>
    </div>
  );
}

function GenerateVisual() {
  return (
    <div className="grid max-w-lg gap-4 sm:grid-cols-[1fr_1.05fr]">
      <Plate className="relative overflow-hidden">
        <div className="bg-paper-raised px-4 py-3 text-kohl"><p className="text-[12px] font-semibold">Primary Health Centre</p><p className="text-[11px] text-dusk">A5 prescription</p></div>
        <div className="relative space-y-2 px-4 py-4 text-[11px] text-kohl">
          <p className="font-semibold">Sunita · 42 · F</p>
          <p className="font-sign text-lg font-bold text-peacock-deep">℞</p>
          <div className="space-y-1.5">
            <div className="h-2 w-[85%] rounded-full bg-paper-deep" /><div className="h-2 w-[70%] rounded-full bg-paper-deep" /><div className="h-2 w-[78%] rounded-full bg-paper-deep" />
          </div>
          <div className="pt-3"><div className="h-px bg-paper/20" /><p className="mt-1.5 text-[11px] text-dusk">Confirmed by doctor</p></div>
          <span className="pointer-events-none absolute inset-0 grid -rotate-[28deg] place-items-center font-sign font-bold tracking-widest text-sindoor-deep/20">SAMPLE</span>
        </div>
        <p className="flex items-center gap-1.5 border-t border-paper-deep px-4 py-2.5 text-[13px] font-semibold text-kohl"><FileText className="h-3.5 w-3.5 text-peacock-deep" />Printable PDF</p>
      </Plate>
      <div className="rounded-[14px] border border-kohl/10 bg-paper-raised p-5 text-kohl sm:mt-10">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold"><Volume2 className="h-4 w-4 text-peacock" />Patient voice message</p>
        <div className="mt-3 flex gap-1 rounded-full bg-paper p-1 text-[13px]">
          <span className="flex-1 rounded-full py-1.5 text-center text-dusk" lang="hi">हिंदी</span>
          <span className="flex-1 rounded-full bg-paper-raised py-1.5 text-center font-semibold text-kohl" lang="mr">मराठी</span>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-peacock text-paper-raised"><Play className="h-4 w-4 translate-x-px" /></span>
          <Wave bars={22} height="h-7" seed={2} />
        </div>
        <p className="mt-3 text-[13px] text-dusk">From the confirmed prescription only</p>
      </div>
    </div>
  );
}

function SunoVisual() {
  return (
    <div className="max-w-md">
      <Plate className="p-5 text-center">
        <p className="font-sign text-xl font-bold text-kohl [font-stretch:92%]">One approved set of instructions</p>
      </Plate>
      <svg viewBox="0 0 200 48" className="mx-auto h-12 w-3/4" aria-hidden>
        <path d="M100 0 V14 L76 38 H40 V48" stroke="#087569" strokeWidth="6" fill="none" strokeLinejoin="round" />
        <path d="M100 14 L124 38 H160 V48" stroke="#4b4fc4" strokeWidth="6" fill="none" strokeLinejoin="round" />
      </svg>
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-[14px] border-[3px] border-peacock bg-paper-raised p-5 text-kohl">
          <MessageCircle className="h-6 w-6 text-peacock-deep" />
          <p className="mt-3 font-semibold">WhatsApp</p>
          <p className="mt-1 text-sm text-dusk">Smartphone users</p>
          <span className="mt-3 inline-block"><Tag tone="ghost">Coming soon</Tag></span>
        </div>
        <div className="rounded-[14px] border-[3px] border-neel bg-paper-raised p-5 text-kohl">
          <PhoneCall className="h-6 w-6 text-[#4b4fc4]" />
          <p className="mt-3 font-semibold">Parchi Suno</p>
          <p className="mt-1 text-sm text-dusk">Basic phone users</p>
          <span className="mt-3 inline-block"><Tag tone="parchi">Live</Tag></span>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------- delivery: the line forks ---------------------------------- */

function Delivery() {
  return (
    <section id="for-patients" className="scroll-mt-16 bg-paper-raised text-kohl">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <div className="reveal max-w-4xl">
          <LineHeading tone="cobalt">One prescription. <span className="text-neel">Every kind of phone.</span></LineHeading>
          <p className="mt-6 max-w-[52ch] text-lg text-dusk sm:ml-[4.5rem]">Healthcare accessibility shouldn&apos;t depend on the phone you own.</p>
        </div>

        <svg viewBox="0 0 1000 90" preserveAspectRatio="none" className="mt-12 hidden h-[90px] w-full lg:block" aria-hidden>
          <path d="M500 0 V24 L456 68 H250 V90" stroke="#087569" strokeWidth="8" fill="none" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          <path d="M500 24 L544 68 H750 V90" stroke="#4b4fc4" strokeWidth="8" fill="none" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>

        <div className="mt-12 grid items-start gap-16 lg:mt-0 lg:grid-cols-2 lg:gap-12">
          <div className="reveal rounded-[18px] border-[3px] border-peacock bg-paper-deep px-6 pb-10 pt-10 sm:px-10">
            <Smartphone />
            <div className="mx-auto mt-10 max-w-md">
              <p className="font-sign text-[clamp(1.5rem,2.4vw,1.9rem)] font-bold [font-stretch:90%]">Smartphone · WhatsApp</p>
              <p className="mt-3 text-[17px] leading-relaxed text-dusk">Patients can listen to approved instructions in their preferred language and replay them whenever they need to.</p>
              <p className="mt-4 inline-flex items-center gap-2 rounded-[6px] bg-haldi/20 px-3 py-1.5 text-[13px] text-kohl"><span className="h-2 w-2 rounded-full bg-haldi" />Coming soon. You can already preview the message in the app.</p>
            </div>
          </div>
          <div className="reveal rounded-[18px] border-[3px] border-neel bg-paper px-6 pb-10 pt-10 text-kohl sm:px-10">
            <FeaturePhone />
            <div className="mx-auto mt-10 max-w-md">
              <p className="font-sign text-[clamp(1.5rem,2.4vw,1.9rem)] font-bold [font-stretch:90%]">Basic phone · Parchi Suno</p>
              <p className="mt-1 text-[#4b4fc4]">Apni parchi. Apni bhasha mein.</p>
              <ol className="mt-5 space-y-2 text-dusk">
                {["Parchi calls the patient's phone", "They press 1 and enter the 6-digit PIN from their printout", "They hear the doctor's approved instructions in Hindi or Marathi", "Press 3 to switch language, or 2 to ask the clinic for help"].map((s) => (
                  <li key={s} className="flex items-start gap-3"><span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full border-2 border-[#4b4fc4]" aria-hidden />{s}</li>
                ))}
              </ol>
              <div className="mt-5 flex flex-wrap gap-2">
                {["No smartphone required", "No mobile internet", "No app installation"].map((t) => <Tag key={t} tone="ghost">{t}</Tag>)}
              </div>
              <p className="mt-4 inline-flex items-center gap-2 rounded-[6px] bg-peacock/15 px-3 py-1.5 text-[13px] font-medium text-kohl"><span className="h-2 w-2 rounded-full bg-peacock" />Live now. Works on any phone that can take a call.</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Smartphone() {
  return (
    <div className="mx-auto w-[280px] rounded-[40px] border-[10px] border-kohl bg-[#efe7dd]">
      <div className="flex items-center gap-3 rounded-t-[30px] bg-[#075e54] px-4 pb-3 pt-6 text-white">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-kohl/20 text-sm font-semibold">P</span>
        <div className="leading-tight"><p className="text-sm font-semibold">PHC · Parchi</p><p className="text-[11px] text-white/75">Prescription instructions</p></div>
      </div>
      <div className="space-y-2.5 p-3 pb-6">
        <div className="max-w-[88%] rounded-xl rounded-tl-none bg-white p-2.5 text-[13px] leading-snug text-slate-800" lang="mr">
          नमस्कार सुनीता. डॉक्टरांनी तुमच्यासाठी ही औषधे लिहिली आहेत.
          <p className="mt-1 text-right text-[10px] text-slate-500">10:42</p>
        </div>
        <div className="max-w-[88%] rounded-xl rounded-tl-none bg-white p-2.5">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#075e54] text-white"><Play className="h-3.5 w-3.5 translate-x-px" /></span>
            <Wave bars={20} tone="bg-[#075e54]" height="h-6" seed={4} />
          </div>
          <p className="mt-1 text-right text-[10px] text-slate-500">0:31 · मराठी</p>
        </div>
        <div className="flex max-w-[88%] items-center gap-2 rounded-xl rounded-tl-none bg-white p-2.5">
          <span className="grid h-9 w-8 place-items-center rounded bg-sindoor/15 text-[10px] font-bold text-sindoor-deep">PDF</span>
          <div className="text-[12px] leading-tight text-slate-700"><p className="font-semibold">Prescription.pdf</p><p className="text-slate-500">A5 · 1 page</p></div>
        </div>
      </div>
    </div>
  );
}

function FeaturePhone() {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
  return (
    <div className="mx-auto w-[230px] rounded-[36px] bg-paper-deep p-4 ring-1 ring-kohl/15">
      <p className="text-center font-sign text-[11px] font-bold tracking-[0.3em] text-[#4b4fc4]">PARCHI SUNO</p>
      <div className="mt-3 rounded-lg bg-[#c9dcb8] p-3 font-mono text-[12px] leading-relaxed text-[#1b2a12]">
        <p className="flex justify-between text-[10px]"><Signal className="h-3 w-3" aria-hidden /><span>10:42</span></p>
        <p className="mt-1.5">Prescription PIN</p>
        <p className="text-base tracking-[0.25em]">4 8 2 9 _ _</p>
        <p className="mt-1.5 border-t border-[#1b2a12]/25 pt-1.5">2 · Ask for help</p>
        <p>3 · Change language</p>
      </div>
      <div className="mt-4 flex justify-between px-2">
        <span className="h-3 w-10 rounded-full bg-peacock" /><span className="h-6 w-6 rounded-full bg-kohl/10" /><span className="h-3 w-10 rounded-full bg-sindoor" />
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {keys.map((k) => (
          <span key={k} className={`grid h-9 place-items-center rounded-xl text-sm font-semibold ${k === "2" || k === "3" ? "bg-neel text-white" : "bg-kohl/10 text-paper-raised"}`}>{k}</span>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------- continuity: the line loops back ---------------------------------- */

function Continuity() {
  return (
    <section className="bg-paper">
      <div className="mx-auto grid max-w-7xl items-center gap-14 px-5 py-24 sm:px-8 lg:grid-cols-2 lg:py-32">
        <div className="reveal">
          <LineHeading tone="parchi" light>The consultation ends. <span className="text-peacock">The care doesn&apos;t have to.</span></LineHeading>
          <p className="mt-6 max-w-[48ch] text-lg leading-relaxed text-dusk sm:ml-[4.5rem]">After the visit, Parchi calls the patient on any phone and plays their instructions again. If they press 2 to ask for help, the clinic sees it on the dashboard straight away.</p>
          <p className="mt-5 inline-flex items-center gap-2 rounded-[6px] bg-kohl/10 px-3 py-1.5 text-[13px] text-kohl sm:ml-[4.5rem]"><PhoneCall className="h-3.5 w-3.5 text-peacock" />Live now: real calls, in Hindi or Marathi.</p>
        </div>
        <div className="reveal grid gap-4 sm:grid-cols-[0.9fr_1.1fr]">
          <div className="rounded-[14px] border border-kohl/10 bg-paper-raised p-6 text-center">
            <p lang="hi" className="font-sign text-3xl font-bold [font-stretch:92%]">&ldquo;नमस्ते, Parchi से कॉल है।&rdquo;</p>
            <div className="mt-6 grid gap-2.5 text-left text-sm">
              <span className="flex items-center gap-3 rounded-[10px] bg-peacock px-4 py-3 font-semibold text-paper-raised"><span className="font-sign text-xl font-bold">1</span>Hear my instructions</span>
              <span className="flex items-center gap-3 rounded-[10px] bg-sindoor-deep px-4 py-3 font-semibold text-paper-raised"><span className="font-sign text-xl font-bold">2</span>Ask the clinic for help</span>
            </div>
          </div>
          <Plate className="p-5">
            <p className="font-sign text-[12px] font-semibold uppercase tracking-[0.12em] text-dusk [font-stretch:90%]">Clinic dashboard</p>
            <div className="mt-4 space-y-2.5">
              <div className="flex items-center justify-between gap-3 rounded-[10px] border-2 border-sindoor-deep/50 bg-sindoor/10 px-4 py-3">
                <div><p className="font-semibold text-kohl">Sunita</p><p className="text-[13px] text-sindoor-deep">Pressed 2 · asked for help</p></div>
                <Tag tone="signal">Needs attention</Tag>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-[10px] border border-paper-deep bg-white px-4 py-3">
                <div><p className="font-semibold text-kohl">Ramesh</p><p className="text-[13px] text-dusk">Heard the full instructions</p></div>
                <Tag tone="parchi">Listened</Tag>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-[10px] border-2 border-dashed border-paper-deep px-4 py-3">
                <div><p className="font-semibold text-kohl">Asha</p><p className="text-[13px] text-dusk">Call due in 5 days</p></div>
                <Tag>Scheduled</Tag>
              </div>
            </div>
          </Plate>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- why voice ---------------------------------- */

function WhyVoice() {
  const lines: { title: string; tone: Tone; icon: React.ReactNode; items: string[] }[] = [
    { title: "For the doctor", tone: "parchi", icon: <Mic className="h-5 w-5" />, items: ["Speak instead of type.", "Dictate naturally in Hinglish.", "Correct instructions through speech.", "Remain in control of the prescription."] },
    { title: "For the patient", tone: "cobalt", icon: <Volume2 className="h-5 w-5" />, items: ["Listen instead of depending entirely on reading.", "Understand regional-language instructions.", "Replay approved instructions.", "Hear it on any phone, even without internet."] },
  ];
  return (
    <section id="our-approach" className="scroll-mt-16 bg-paper-raised text-kohl">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <div className="reveal max-w-4xl">
          <LineHeading tone="parchi">Remove voice. <span className="text-dusk">Parchi loses its purpose.</span></LineHeading>
        </div>
        <div className="mt-16 grid gap-12 lg:grid-cols-2 lg:gap-16">
          {lines.map((l) => (
            <div key={l.title} className="reveal">
              <h3 className="flex items-center gap-3 font-sign text-[22px] font-bold [font-stretch:90%]">
                <span className={`grid h-10 w-10 place-items-center rounded-full text-white ${l.tone === "parchi" ? "bg-peacock-deep" : "bg-neel"}`}>{l.icon}</span>
                {l.title}
              </h3>
              <ul className="relative mt-8 space-y-6 pl-12">
                <span className={`absolute bottom-3 left-[14px] top-3 w-2 track-solid ${TONE_TEXT[l.tone]}`} aria-hidden />
                {l.items.map((t) => (
                  <li key={t} className="relative font-sign text-[clamp(1.25rem,2vw,1.6rem)] font-semibold leading-snug [font-stretch:92%]">
                    <span className={`absolute -left-[42px] top-1 h-6 w-6 rounded-full border-[5px] bg-paper-raised ${l.tone === "parchi" ? "border-peacock" : "border-neel"}`} aria-hidden />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="reveal mx-auto mt-20 max-w-4xl text-center font-sign text-[clamp(1.7rem,3.2vw,2.7rem)] font-bold leading-[1.1] [font-stretch:90%] [text-wrap:balance]">
          Voice is not an added feature. <span className="text-peacock-deep">It is the bridge between the doctor and the patient.</span>
        </p>
      </div>
    </section>
  );
}

/* ---------------------------------- bharat ---------------------------------- */

function Bharat() {
  const clinics = ["PHC doctors", "CHC doctors", "Government hospital OPDs", "Rural and semi-urban clinics"];
  const people = ["Patients with limited literacy", "Regional-language speakers", "Elderly patients", "Caregivers", "Patients without smartphones"];
  return (
    <section className="border-t border-paper-deep bg-paper-raised text-kohl">
      <div className="mx-auto max-w-7xl px-5 pb-24 pt-20 sm:px-8 lg:pb-32">
        <div className="reveal grid gap-10 lg:grid-cols-[1.1fr_1fr] lg:items-end">
          <LineHeading tone="parchi">Designed for the clinics that need it most.</LineHeading>
          <p className="max-w-[52ch] text-lg leading-relaxed text-dusk">Parchi is designed around the realities of crowded public OPDs: little time per patient, many languages, and patients who may not read the prescription they are handed.</p>
        </div>
        <div className="reveal mt-14 grid gap-10 lg:grid-cols-2">
          <div>
            <h3 className="font-sign text-[13px] font-semibold uppercase tracking-[0.12em] text-dusk [font-stretch:90%]">Who uses it</h3>
            <ul className="mt-4 flex flex-wrap gap-2.5">{clinics.map((c) => <li key={c} className="rounded-[6px] bg-paper px-4 py-2.5 font-sign text-[17px] font-semibold text-kohl [font-stretch:92%]">{c}</li>)}</ul>
          </div>
          <div>
            <h3 className="font-sign text-[13px] font-semibold uppercase tracking-[0.12em] text-dusk [font-stretch:90%]">Who it helps</h3>
            <ul className="mt-4 flex flex-wrap gap-2.5">{people.map((c) => <li key={c} className="rounded-[6px] bg-paper-deep px-4 py-2.5 font-sign text-[17px] font-semibold text-kohl [font-stretch:92%]">{c}</li>)}</ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- safety ---------------------------------- */

function Safety() {
  const flow: { label: string; form: "solid" | "dash" | "gate" }[] = [
    { label: "Doctor speaks", form: "solid" },
    { label: "Unverified AI draft", form: "dash" },
    { label: "Doctor reviews", form: "dash" },
    { label: "Doctor confirms", form: "gate" },
    { label: "Patient receives approved instructions", form: "solid" },
  ];
  const guards = [
    ["Recording consent", "The microphone stays off until the patient's consent is recorded."],
    ["Missing information is not guessed", "Doses, durations or timings that weren't said stay empty and block confirmation."],
    ["Unknown names and duplicates are flagged", "Unrecognised medicines are never silently swapped; duplicate ingredients raise an alert."],
    ["No patient output before confirmation", "PDF and audio exist only for the doctor-confirmed version. Any edit invalidates them."],
  ];
  return (
    <section className="bg-paper">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-32">
        <div className="reveal max-w-4xl">
          <LineHeading tone="parchi" light>AI documents. <span className="text-peacock">The doctor decides.</span></LineHeading>
        </div>

        <ol className="reveal mt-16 grid gap-0 lg:grid-cols-5" aria-label="How a prescription moves from dictation to patient">
          {flow.map((f, i) => {
            const last = i === flow.length - 1;
            const dashedNext = i < 3; // unverified until the doctor confirms
            return (
              <li key={f.label} className="relative flex gap-4 pb-8 lg:block lg:pb-0 lg:pr-6">
                <div className="relative w-9 shrink-0 lg:h-9 lg:w-auto" aria-hidden>
                  {!last && <span className={`absolute left-[14px] top-4 h-[calc(100%+2rem)] w-2 text-peacock lg:left-4 lg:right-0 lg:top-[14px] lg:h-2 lg:w-auto ${dashedNext ? "track-dash-y lg:track-dash-x" : "track-solid"}`} />}
                  {f.form === "gate" ? (
                    <span className="absolute left-0 top-0 grid h-9 w-9 place-items-center rounded-full border-[6px] border-peacock bg-paper-raised"><span className="h-3 w-3 rounded-full bg-paper" /></span>
                  ) : (
                    <span className={`absolute left-[5px] top-[5px] h-[26px] w-[26px] rounded-full border-[6px] ${f.form === "dash" ? "border-dashed border-haldi bg-paper" : "border-peacock bg-paper-raised"}`} />
                  )}
                </div>
                <p className={`font-sign text-[19px] font-bold leading-tight [font-stretch:90%] lg:mt-5 ${f.form === "dash" ? "text-haldi" : "text-kohl"}`}>{f.label}</p>
              </li>
            );
          })}
        </ol>
        <p className="mt-6 text-[14px] text-dusk">Dashed: unverified, not yet usable. Solid: approved by the doctor.</p>

        <dl className="reveal mt-16 grid gap-x-12 border-t border-kohl/15 sm:grid-cols-2">
          {guards.map(([t, d]) => (
            <div key={t} className="flex gap-4 border-b border-kohl/15 py-7">
              <ShieldCheck className="mt-1 h-5 w-5 shrink-0 text-peacock" aria-hidden />
              <div>
                <dt className="font-sign text-xl font-bold text-kohl [font-stretch:92%]">{t}</dt>
                <dd className="mt-1.5 max-w-[48ch] leading-relaxed text-dusk">{d}</dd>
              </div>
            </div>
          ))}
        </dl>
        <div className="reveal mt-12 flex flex-col items-start justify-between gap-4 rounded-[14px] bg-paper-raised px-6 py-5 text-kohl sm:flex-row sm:items-center">
          <p className="max-w-2xl font-sign text-lg font-semibold [font-stretch:92%]">Parchi never independently diagnoses, recommends treatment or prescribes medicines.</p>
          <span className="inline-flex shrink-0 items-center gap-2 text-sm font-medium text-dusk"><BadgeCheck className="h-4 w-4 text-peacock-deep" />Pilot version. Not yet for clinical use.</span>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- technology ---------------------------------- */

function Technology() {
  const tech = [
    { icon: <Mic className="h-5 w-5" />, name: "ElevenLabs", what: "Speech recognition and multilingual patient audio" },
    { icon: <Sparkles className="h-5 w-5" />, name: "Google Gemini", what: "Structured prescription extraction and corrections" },
    { icon: <Server className="h-5 w-5" />, name: "Next.js", what: "Responsive web application" },
    { icon: <Container className="h-5 w-5" />, name: "Docker", what: "Reproducible startup without secret keys" },
    { icon: <Cloud className="h-5 w-5" />, name: "Google Cloud Run", what: "Hosting" },
    { icon: <PhoneCall className="h-5 w-5" />, name: "Twilio", what: "Phone calls that work on any phone" },
  ];
  return (
    <section className="bg-paper-raised text-kohl">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 lg:py-28">
        <div className="reveal grid gap-10 lg:grid-cols-2 lg:items-end">
          <LineHeading tone="cobalt">Built with AI. <span className="text-neel">Designed to survive without it.</span></LineHeading>
          <p className="max-w-[52ch] text-lg leading-relaxed text-dusk">Parchi starts without any API keys. The sample dictation, typed transcripts, the offline draft parser, doctor review, the PDF and a device-voice fallback keep working when cloud AI is unavailable, with less multilingual understanding than the AI path.</p>
        </div>
        <ul className="reveal mt-14 border-t border-kohl/15">
          {tech.map((t) => (
            <li key={t.name} className="grid grid-cols-[auto_1fr] items-center gap-x-5 gap-y-1 border-b border-kohl/15 py-5 sm:grid-cols-[auto_14rem_1fr]">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-paper text-kohl">{t.icon}</span>
              <p className="font-sign text-xl font-bold [font-stretch:92%]">{t.name}</p>
              <p className="col-start-2 text-dusk sm:col-start-3">{t.what}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ---------------------------------- terminus ---------------------------------- */

function FinalCta() {
  return (
    <section className="relative overflow-hidden bg-paper">
      <div className="relative mx-auto max-w-7xl px-5 py-28 sm:px-8 lg:py-36">
        <div className="flex items-center gap-4" aria-hidden>
          <span className="h-2 w-24 rounded-full bg-peacock" />
          <span className="grid h-12 w-12 place-items-center rounded-full border-[7px] border-peacock bg-paper-raised"><span className="h-3.5 w-3.5 rounded-full bg-paper" /></span>
        </div>
        <h2 className="reveal mt-10 max-w-5xl font-sign text-[clamp(2.5rem,5.6vw,5rem)] font-bold leading-[1] tracking-[-0.02em] text-kohl [font-stretch:88%] [text-wrap:balance]">
          The doctor shouldn&apos;t have to type. <span className="text-peacock">The patient shouldn&apos;t have to read.</span>
        </h2>
        <p lang="hi" className="mt-8 font-sign text-[clamp(1.4rem,2.4vw,2rem)] font-medium text-dusk">बोलकर लिखो। समझकर लो।</p>
        <div className="mt-12 flex flex-wrap gap-3">
          <Link href="/dashboard" className="group inline-flex items-center gap-2 rounded-full bg-peacock px-8 py-4 font-sign text-lg font-bold text-paper-raised transition-colors hover:bg-peacock-deep [font-stretch:92%]">
            Experience Parchi <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
          <a href="#how-it-works" className="inline-flex items-center gap-2 rounded-full border border-kohl/25 px-7 py-4 font-sign text-lg font-semibold text-kohl transition-colors hover:bg-kohl/10 [font-stretch:92%]">See how it works</a>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-kohl/10 bg-paper-deep text-dusk">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-10 sm:px-8 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <BrandMark className="h-8 w-8" />
          <div>
            <p className="font-sign text-lg font-bold text-kohl">Parchi</p>
            <p className="text-[13px]">Built for the Scaler × Wispr Flow Hackathon.</p>
          </div>
        </div>
        <p className="text-[13px] md:max-w-sm md:text-center">Pilot version, not yet for clinical use. Parchi does not diagnose or prescribe.</p>
        <a href={REPO} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-medium text-kohl hover:text-peacock"><Code2 className="h-4 w-4" />GitHub repository</a>
      </div>
    </footer>
  );
}
