import { CATALOG, findInText, suggest, type CatalogEntry } from "./catalog";
import { DraftSchema } from "./schema";
import type { Clarification, DraftMedicine, DraftState } from "./types";
import { AMBIGUOUS_FREQUENCY, AMBIGUOUS_TIMING, FREQUENCIES, NUMBER_PATTERN, TIMINGS, detectDose, toNumber } from "./vocab";

/**
 * Deterministic Hinglish dictation parser.
 * Principle: only record what was spoken. Anything missing stays null;
 * anything ambiguous keeps the literal words and is flagged for clarification.
 */

export interface ParseResult {
  draft: DraftState;
  unplaced: string[];
  notes: string[];
}

export const uid = () => Math.random().toString(36).slice(2, 10);

const FOLLOW_UP_RE = new RegExp(
  `${NUMBER_PATTERN}\\s*(din|days?|hafte|hafta|weeks?)\\s*(ke\\s+)?(baad|bad|after)?\\s*(phir\\s+se\\s+)?(dikhana|dikhaye|dikhayen|dikhaiye|aana|aaiye|aayein|follow[\\s-]*up|review|milna|check[\\s-]*up)`,
  "i",
);
const FOLLOW_UP_EN_RE = new RegExp(`(follow[\\s-]*up|review)\\s*(in|after)?\\s*${NUMBER_PATTERN}\\s*(days?|din|weeks?)`, "i");
const ADVICE_RE = /gargle|garare|paani|aaram|\brest\b|parhez|avoid|mat\s+(khana|karna|lena|khaye)|piyo|piyen|piye|bhaap|steam|namak|halka\s+khana|liquid|tel\s+wala/i;
const MED_CUE_RE = /\b(\d+\s*(mg|mcg|ml|gm)|tablet|tab|goli|capsule|cap|syrup|baar|roz|rozana|injection)\b/i;
const DIAGNOSIS_RE = /bukhar|fever|infection|khansi|cough|dard|pain|sardi|\bcold\b|zukam|ulti|vomit|dast|diarr|itis\b|diagnos|throat|gala|\bbp\b|sugar|diabet|hypertens|allerg|kamzori|chakkar/i;
const STOPWORDS = new Set(["aur", "and", "ki", "ka", "ke", "se", "mein", "me", "do", "roz", "din", "baar", "bar", "tablet", "tab", "goli", "capsule", "syrup", "dena", "lena", "lijiye", "ko", "the", "then", "phir"]);

function splitSentences(text: string): string[] {
  return text
    .split(/(?<!\d)[.।](?!\d)|\n+|;/)
    .map((s) => s.trim().replace(/^[,\s]+|[,\s]+$/g, ""))
    .filter(Boolean);
}

/** Split a sentence at every catalog drug mention so "X ... aur Y ..." becomes two medicine segments. */
function splitByDrugs(sentence: string): { entry: CatalogEntry | null; spoken: string; segment: string }[] {
  const hits: { entry: CatalogEntry; spoken: string; index: number }[] = [];
  for (const entry of CATALOG) {
    for (const term of [entry.name, ...entry.aliases]) {
      const re = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi");
      let m: RegExpExecArray | null;
      while ((m = re.exec(sentence))) hits.push({ entry, spoken: m[0], index: m.index });
    }
  }
  // drop overlapping hits (keep the longest at a given index, e.g. "Amoxicillin + Clavulanic acid")
  hits.sort((a, b) => a.index - b.index || b.spoken.length - a.spoken.length);
  const kept = hits.filter((h, i) => i === 0 || h.index >= hits[i - 1].index + hits[i - 1].spoken.length);
  return kept.map((h, i) => ({
    entry: h.entry,
    spoken: h.spoken,
    segment: sentence.slice(h.index, kept[i + 1]?.index ?? sentence.length).replace(/\b(aur|and)\s*$/i, "").trim(),
  }));
}

function parseStrength(rest: string, entry: CatalogEntry | null) {
  const notes: string[] = [];
  const clarify: Clarification[] = [];
  const withUnit = /(\d+(?:\.\d+)?(?:\/\d+)?)\s*(mg|mcg|gm|g|ml)\b/i.exec(rest);
  if (withUnit) {
    const unit = withUnit[2].toLowerCase() === "gm" ? "g" : withUnit[2].toLowerCase();
    return { strength: `${withUnit[1]} ${unit}`, rest: rest.replace(withUnit[0], " "), notes, clarify };
  }
  const leading = /^\s*(\d+(?:\.\d+)?(?:\/\d+)?)\b/.exec(rest);
  if (leading) {
    const num = leading[1];
    const fromCatalog = entry?.strengths.find((s) => s.split(" ")[0] === num);
    const remaining = rest.slice(leading[0].length);
    if (fromCatalog) {
      notes.push(`Unit not spoken; "${num}" matched demo catalog strength ${fromCatalog}. Verify.`);
      return { strength: fromCatalog, rest: remaining, notes, clarify };
    }
    clarify.push({ field: "strength", literal: num, reason: "Number spoken without a unit and not in the demo catalog" });
    return { strength: null, rest: remaining, notes, clarify };
  }
  return { strength: null, rest, notes, clarify };
}

function parseFrequency(text: string): { value: string | null; clarify: Clarification[] } {
  for (const re of AMBIGUOUS_FREQUENCY) {
    const m = re.exec(text);
    if (m) return { value: null, clarify: [{ field: "frequency", literal: m[0], reason: "Frequency is ambiguous" }] };
  }
  const found = FREQUENCIES.map((f) => ({ f, m: f.patterns.map((p) => p.exec(text)).find(Boolean) ?? null })).filter((x) => x.m);
  const families = new Set(found.map((x) => x.f.code.replace(/\d$/, "")));
  if (families.size > 1) {
    return { value: null, clarify: [{ field: "frequency", literal: found.map((x) => x.m![0]).join(" / "), reason: "More than one frequency was spoken" }] };
  }
  if (found.length) return { value: found[0].f.label, clarify: [] };
  const literal = /\b\w+\s+(baar|bar)\b/i.exec(text);
  if (literal) return { value: null, clarify: [{ field: "frequency", literal: literal[0], reason: "Frequency phrase not recognised" }] };
  return { value: null, clarify: [] };
}

function parseTiming(text: string): { value: string | null; clarify: Clarification[] } {
  for (const re of AMBIGUOUS_TIMING) {
    const m = re.exec(text);
    if (m) return { value: null, clarify: [{ field: "timing", literal: m[0], reason: "Meal timing is ambiguous" }] };
  }
  const found = TIMINGS.map((t) => ({ t, m: t.patterns.map((p) => p.exec(text)).find(Boolean) ?? null })).filter((x) => x.m);
  if (found.length > 1) {
    return { value: null, clarify: [{ field: "timing", literal: found.map((x) => x.m![0]).join(" / "), reason: "Conflicting meal timings were spoken" }] };
  }
  return { value: found[0]?.t.label ?? null, clarify: [] };
}

export function parseDuration(text: string): number | null {
  const days = new RegExp(`\\b${NUMBER_PATTERN}\\s*(din|days?)\\b(?!\\s*(mein|me|se|baad|bad|ke\\s+baad)\\b)`, "i").exec(text);
  if (days) return toNumber(days[1]);
  const weeks = new RegExp(`\\b${NUMBER_PATTERN}\\s*(hafte|hafta|weeks?)\\b(?!\\s*(baad|bad)\\b)`, "i").exec(text);
  if (weeks) { const n = toNumber(weeks[1]); return n ? n * 7 : null; }
  return null;
}

export function parseMedicineSegment(segment: string, entry: CatalogEntry | null, spokenName: string): DraftMedicine {
  const afterName = segment.slice(segment.toLowerCase().indexOf(spokenName.toLowerCase()) + spokenName.length);
  const s = parseStrength(afterName, entry);
  const freq = parseFrequency(s.rest);
  const timing = parseTiming(s.rest);
  const notes = [...s.notes];
  let name: string = spokenName;
  if (entry) {
    const isAlias = entry.name.toLowerCase() !== spokenName.toLowerCase();
    name = isAlias ? `${spokenName[0].toUpperCase()}${spokenName.slice(1)}` : entry.name;
    if (isAlias) notes.push(`"${spokenName}" is a brand listed under ${entry.name} in the demo catalog.`);
  }
  return {
    id: uid(),
    name,
    strength: s.strength,
    dose: detectDose(s.rest),
    frequency: freq.value,
    timing: timing.value,
    duration_days: parseDuration(s.rest),
    catalogId: entry?.id ?? null,
    nameVerified: false,
    spoken: segment,
    clarify: [...s.clarify, ...freq.clarify, ...timing.clarify],
    notes,
  };
}

function guessUnknownName(sentence: string): string | null {
  const token = sentence
    .split(/[\s,]+/)
    .find((w) => /^[a-z][a-z-]{2,}$/i.test(w) && !STOPWORDS.has(w.toLowerCase()) && toNumber(w) === null);
  return token ?? null;
}

const asSentence = (s: string) => {
  const t = s.trim();
  return t ? t[0].toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? "" : ".") : t;
};

export function parseTranscript(transcript: string): ParseResult {
  const draft: DraftState = { diagnosis: null, medicines: [], advice: [], follow_up_days: null };
  const unplaced: string[] = [];
  const notes: string[] = [];
  const diagnosis: string[] = [];

  const queue = splitSentences(transcript);
  while (queue.length) {
    const sentence = queue.shift()!;
    const drugs = findInText(sentence) ? splitByDrugs(sentence) : [];
    if (drugs.length) {
      // Words spoken before the first medicine (e.g. an unpunctuated complaint) must never be silently dropped.
      const prefix = sentence.slice(0, sentence.indexOf(drugs[0].segment)).replace(/[,\s]+$/, "").trim();
      if (/[\p{L}\p{N}]/u.test(prefix)) queue.unshift(prefix);
      for (const d of drugs) draft.medicines.push(parseMedicineSegment(d.segment, d.entry, d.spoken));
      continue;
    }
    const fu = FOLLOW_UP_RE.exec(sentence) ?? FOLLOW_UP_EN_RE.exec(sentence);
    if (fu) {
      const numToken = fu.slice(1).find((g) => g && toNumber(g) !== null)!;
      const unit = fu[0].match(/hafte|hafta|week/i) ? 7 : 1;
      draft.follow_up_days = (toNumber(numToken) ?? 0) * unit || null;
      continue;
    }
    if (ADVICE_RE.test(sentence)) {
      draft.advice.push(asSentence(sentence));
      continue;
    }
    if (MED_CUE_RE.test(sentence)) {
      const unknown = guessUnknownName(sentence);
      if (unknown) {
        const med = parseMedicineSegment(sentence, null, unknown);
        const sugg = suggest(unknown).map((x) => x.term);
        med.notes.push(sugg.length ? `Not in demo catalog. Possible matches (suggestions only): ${sugg.join(", ")}.` : "Not in demo catalog.");
        draft.medicines.push(med);
        continue;
      }
    }
    if (DIAGNOSIS_RE.test(sentence)) {
      diagnosis.push(sentence);
      continue;
    }
    unplaced.push(sentence);
  }

  draft.diagnosis = diagnosis.length ? asSentence(diagnosis.join("; ")).replace(/\.$/, "") : null;
  if (/[\u0900-\u097F]/.test(transcript))
    notes.push("Transcript contains Devanagari. Offline preparation only reads medicine names and numbers written in English letters (not e.g. “पैरासिटामोल”), and no Devanagari frequency, timing, duration or follow-up words — complete those fields manually, or use AI preparation.");
  if (unplaced.length) notes.push(`${unplaced.length} dictated sentence(s) could not be placed. Review them below.`);

  // Contract check — the plain schema view must always validate.
  DraftSchema.parse(toSchemaDraft(draft));
  return { draft, unplaced, notes };
}

/** Strip review metadata to the exact public schema. */
export function toSchemaDraft(d: DraftState) {
  return {
    diagnosis: d.diagnosis,
    medicines: d.medicines.map(({ name, strength, dose, frequency, timing, duration_days }) => ({ name, strength, dose, frequency, timing, duration_days })),
    advice: d.advice,
    follow_up_days: d.follow_up_days,
  };
}
