/** Hinglish vocabulary used by the deterministic demo parser and patient scripts. */

export const NUMBER_WORDS: Record<string, number> = {
  ek: 1, one: 1, do: 2, two: 2, teen: 3, tin: 3, three: 3, char: 4, chaar: 4, four: 4,
  paanch: 5, panch: 5, paach: 5, five: 5, chhe: 6, chhah: 6, cheh: 6, six: 6, saat: 7, seven: 7,
  aath: 8, eight: 8, nau: 9, nine: 9, das: 10, ten: 10, gyarah: 11, barah: 12, pandrah: 15,
  bees: 20, tees: 30,
};

export const NUMBER_PATTERN = `(\\d+|${Object.keys(NUMBER_WORDS).join("|")})`;

/** Devanagari number words and digits (Hindi/Marathi). Used with Devanagari-specific patterns (\\b does not apply). */
export const DEVANAGARI_NUMBERS: Record<string, number> = {
  "एक": 1, "दो": 2, "दोन": 2, "तीन": 3, "चार": 4, "पांच": 5, "पाँच": 5, "पाच": 5, "छह": 6, "छः": 6, "सहा": 6, "सात": 7, "आठ": 8, "नौ": 9, "नऊ": 9, "दस": 10, "दहा": 10,
};
export const DEVANAGARI_NUMBER_PATTERN = `([०-९0-9]+|${Object.keys(DEVANAGARI_NUMBERS).join("|")})`;

export function toNumber(token: string): number | null {
  if (/^\d+$/.test(token)) return parseInt(token, 10);
  if (/^[०-९]+$/.test(token)) return parseInt(token.replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d))), 10);
  return NUMBER_WORDS[token.toLowerCase()] ?? DEVANAGARI_NUMBERS[token] ?? null;
}

export interface Frequency { code: string; label: string; hi: string; mr: string; slots: ("morning" | "afternoon" | "evening" | "night")[] | null; patterns: RegExp[] }

/** Order matters: more specific phrases first. `slots` is set ONLY when the time of day was explicitly part of the phrase (never inferred from a count). */
export const FREQUENCIES: Frequency[] = [
  { code: "BD", label: "Twice a day — morning & evening (BD)", hi: "दिन में दो बार, सुबह और शाम", mr: "दिवसातून दोनदा, सकाळी आणि संध्याकाळी", slots: ["morning", "evening"], patterns: [/subah[\s-]*(aur\s+)?shaam/i, /morning\s*(and|&)\s*evening/i, /सुबह\s*(और\s*)?शाम/] },
  { code: "TDS", label: "Three times a day (TDS)", hi: "दिन में तीन बार", mr: "दिवसातून तीन वेळा", slots: null, patterns: [/(din\s+(mein|me)\s+)?(teen|tin|3)\s*(baar|bar|times)/i, /\b(tds|tid|thrice)\b/i, /\bthree\s+times\b/i, /(दिन\s*में\s*)?(तीन|3)\s*बार/] },
  { code: "QID", label: "Four times a day (QID)", hi: "दिन में चार बार", mr: "दिवसातून चार वेळा", slots: null, patterns: [/(din\s+(mein|me)\s+)?(char|chaar|4)\s*(baar|bar|times)/i, /\bqid\b/i, /\bfour\s+times\b/i, /(दिन\s*में\s*)?(चार|4)\s*बार/] },
  { code: "BD2", label: "Twice a day (BD)", hi: "दिन में दो बार", mr: "दिवसातून दोनदा", slots: null, patterns: [/(din\s+(mein|me)\s+)?\b(do|2)\s*(baar|bar|times)/i, /\b(bd|bid|twice)\b/i, /\btwo\s+times\b/i, /(दिन\s*में\s*)?(दो|2)\s*बार/] },
  { code: "OD", label: "Once a day (OD)", hi: "दिन में एक बार", mr: "दिवसातून एकदा", slots: null, patterns: [/\b(ek|1)\s*(baar|bar)\s*(roz|rozana|daily)/i, /\b(roz|rozana|din\s+(mein|me))\s*(ek|1)\s*(baar|bar)/i, /\bonce\s+(a\s+)?daily\b|\bonce\s+a\s+day\b|\bod\b/i, /(दिन\s*में|रोज़?|रोजाना)\s*(एक|1)\s*बार|(एक|1)\s*बार\s*(रोज़?|रोजाना)/] },
  { code: "OM", label: "Once a day — morning", hi: "सुबह एक बार", mr: "सकाळी एकदा", slots: ["morning"], patterns: [/\bsubah\b(?![\s-]*(aur\s+)?shaam)/i, /\b(in\s+the\s+)?morning\b(?!\s*(and|&)\s*evening)/i, /सुबह(?!\s*(और\s*)?शाम)/] },
  // Explicit hourly intervals: the interval itself is preserved (never re-labelled as "twice/thrice a day").
  { code: "Q6H", label: "Every 6 hours (interval)", hi: "हर 6 घंटे पर", mr: "दर 6 तासांनी", slots: null, patterns: [/\b(har|every)\s*(6|chhe|chhah|six)\s*(ghante|ghanta|hours?|hrs?)\b/i, /\bq6h\b/i, /हर\s*(6|छह|छः)\s*घंटे/] },
  { code: "Q8H", label: "Every 8 hours (interval)", hi: "हर 8 घंटे पर", mr: "दर 8 तासांनी", slots: null, patterns: [/\b(har|every)\s*(8|aath|eight)\s*(ghante|ghanta|hours?|hrs?)\b/i, /\bq8h\b/i, /हर\s*(8|आठ)\s*घंटे/] },
  { code: "Q12H", label: "Every 12 hours (interval)", hi: "हर 12 घंटे पर", mr: "दर 12 तासांनी", slots: null, patterns: [/\b(har|every)\s*(12|barah|twelve)\s*(ghante|ghanta|hours?|hrs?)\b/i, /\bq12h\b/i, /हर\s*(12|बारह)\s*घंटे/] },
  { code: "HS", label: "Once at night (HS)", hi: "रात को सोते समय", mr: "रात्री झोपताना", slots: ["night"], patterns: [/raat\s+ko\b(\s+sote\s+(samay|waqt))?(\s+ek\s+baar)?/i, /\b(hs|at\s+bedtime)\b/i, /रात\s*को(\s*सोते\s*समय)?/] },
  { code: "SOS", label: "Only when needed (SOS)", hi: "ज़रूरत होने पर ही", mr: "गरज असेल तेव्हाच", slots: null, patterns: [/zaru?rat\s+(ho|pade)\s*(to|tab)?/i, /\b(sos|as\s+needed|prn)\b/i, /(ज़रूरत|जरूरत)\s*(हो|पड़े)/] },
];

/** Phrases that mention frequency but don't define a schedule — must be clarified by the doctor. */
export const AMBIGUOUS_FREQUENCY = [/\b(do|2)[\s-]*(teen|3)\s*(baar|bar)/i, /kabhi[\s-]*kabhi/i, /jab\s+(bhi\s+)?(dard|bukhar|zarurat)/i, /\bbeech[\s-]*beech\b/i];

export interface Timing { code: string; label: string; hi: string; mr: string; patterns: RegExp[] }

export const TIMINGS: Timing[] = [
  { code: "AF", label: "After food", hi: "खाने के बाद", mr: "जेवणानंतर", patterns: [/khane?\s+ke\s+(baad|bad)/i, /khana\s+kha\s*ke/i, /after\s+(food|meals?)/i, /खाने\s*के\s*बाद|जेवणानंतर/] },
  { code: "BF", label: "Before food", hi: "खाने से पहले", mr: "जेवणाआधी", patterns: [/khane?\s+(se|ke)\s+pehle/i, /before\s+(food|meals?)/i, /खाने\s*(से|के)\s*पहले|जेवणाआधी/] },
  { code: "ES", label: "Empty stomach", hi: "खाली पेट", mr: "उपाशीपोटी", patterns: [/khali\s+pet/i, /empty\s+stomach/i, /खाली\s*पेट|उपाशीपोटी/] },
  { code: "WF", label: "With food", hi: "खाने के साथ", mr: "जेवणासोबत", patterns: [/khane?\s+ke\s+saath/i, /with\s+(food|meals?)/i, /खाने\s*के\s*साथ|जेवणासोबत/] },
];

/** Phrases that mention food but don't resolve to one timing. */
export const AMBIGUOUS_TIMING = [/khane?\s+ke\s+aas[\s-]*paas/i, /khane?\s+(se\s+)?pehle\s+ya\s+baad/i];

export const frequencyByLabel = (label: string | null) => FREQUENCIES.find((f) => f.label === label) ?? null;
export const timingByLabel = (label: string | null) => TIMINGS.find((t) => t.label === label) ?? null;

export const DOSE_PRESETS = ["1 tablet", "½ tablet", "2 tablets", "1 capsule", "5 ml", "1 sachet"];

/** Largest per-dose count accepted from speech. A bigger number next to "tablet" is almost certainly the strength ("650 tablet"). */
export const MAX_UNITS_PER_DOSE = 10;
const countDose = (n: number | null, one: string, many: string) => (n === null || n < 1 || n > MAX_UNITS_PER_DOSE ? null : n === 1 ? `1 ${one}` : `${n} ${many}`);

const DOSE_PATTERNS: { re: RegExp; to: (m: RegExpExecArray) => string | null }[] = [
  { re: /\b(aadhi|adhi|half(\s+a)?)\s+(goli|tablet)\b/i, to: () => "½ tablet" },
  { re: /\b(dedh|derh|one\s+and\s+a\s+half)\s+(goli|goliyan|tablets?)\b/i, to: () => "1½ tablets" },
  { re: /(आधी|आधा)\s*(गोली|टैबलेट)/, to: () => "½ tablet" },
  { re: /(डेढ़|डेढ)\s*(गोली|गोलियाँ|टैबलेट)/, to: () => "1½ tablets" },
  { re: new RegExp(`${DEVANAGARI_NUMBER_PATTERN}\\s*(गोली|गोलियाँ|गोलियां|टैबलेट)`), to: (m) => countDose(toNumber(m[1]), "tablet", "tablets") },
  { re: new RegExp(`${DEVANAGARI_NUMBER_PATTERN}\\s*(कैप्सूल)`), to: (m) => countDose(toNumber(m[1]), "capsule", "capsules") },
  { re: new RegExp(`\\b${NUMBER_PATTERN}\\s+(goli|goliyan|tablets?|tab)\\b`, "i"), to: (m) => countDose(toNumber(m[1]), "tablet", "tablets") },
  { re: new RegExp(`\\b${NUMBER_PATTERN}\\s+(capsules?|cap)\\b`, "i"), to: (m) => countDose(toNumber(m[1]), "capsule", "capsules") },
  { re: /\b(\d+(?:\.\d+)?)\s*(ml|chammach)\b/i, to: (m) => `${m[1]} ${m[2].toLowerCase() === "ml" ? "ml" : "teaspoon"}` },
  { re: /\b(ek|1)\s+(packet|sachet)\b/i, to: () => "1 sachet" },
];

/** Only returns a dose if a dose phrase was actually spoken. Never derived from strength. */
export function detectDose(text: string): string | null {
  for (const p of DOSE_PATTERNS) {
    const m = p.re.exec(text);
    if (m) { const v = p.to(m); if (v) return v; }
  }
  return null;
}

/** A large number directly before a unit word ("650 tablet") — strength, never a count. Returns the literal. */
export function implausibleDose(text: string): string | null {
  const m = /\b(\d{2,5})\s+(goli|goliyan|tablets?|tab|capsules?|cap)\b/i.exec(text);
  return m && parseInt(m[1], 10) > MAX_UNITS_PER_DOSE ? m[0] : null;
}

/** Route ONLY when explicitly dictated. */
export function detectRoute(text: string): string | null {
  if (/\b(muh|munh|mooh)\s+se\b|\bby\s+mouth\b|\borally\b|मुँह\s*से|मुंह\s*से/i.test(text)) return "Oral";
  if (/jeebh\s+ke\s+(neeche|niche)|\bsublingual|जीभ\s*के\s*नीचे/i.test(text)) return "Sublingual";
  return null;
}

/* Dosage-form words: see lib/medicines/form.ts (formsSpoken). */
