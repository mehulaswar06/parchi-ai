import { catalogById, findMentions, suggest } from "./catalog";
import { matchMedicine } from "./medicines/match";
import { refreshMatch } from "./medicines/draftMatch";
import { SLOT_PATTERN_RE, slotLabel } from "./medicines/quantity";
import { brandById } from "./medicines/registry";
import { DraftSchema } from "./schema";
import type { Clarification, DraftMedicine, DraftState } from "./types";
import { AMBIGUOUS_FREQUENCY, AMBIGUOUS_TIMING, DEVANAGARI_NUMBER_PATTERN, FREQUENCIES, NUMBER_PATTERN, TIMINGS, detectDose, detectRoute, implausibleDose, toNumber } from "./vocab";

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

/** Split a sentence at every registry medicine mention so "X ... aur Y ..." becomes two medicine segments. */
function splitByDrugs(sentence: string): { spoken: string; segment: string }[] {
  const hits = findMentions(sentence);
  return hits.map((h, i) => ({
    spoken: h.spoken,
    segment: sentence.slice(h.index, hits[i + 1]?.index ?? sentence.length).replace(/(\b(aur|and)|और)\s*$/i, "").trim(),
  }));
}

/** Catalogue strengths for unit attachment come only from an EXACT generic/verified-brand match. */
function parseStrength(rest: string, entry: { strengths: string[] } | null) {
  const notes: string[] = [];
  const clarify: Clarification[] = [];
  // Liquid strength is a concentration ("120 mg/5 ml", "250 mg per 5 ml"); a bare "5 ml" is a dose volume, never a strength.
  const conc = /(\d+(?:\.\d+)?)\s*(mg|mcg|g)\s*(?:\/|per)\s*(\d+(?:\.\d+)?)\s*ml\b/i.exec(rest);
  if (conc) return { strength: `${conc[1]} ${conc[2].toLowerCase()}/${conc[3]} ml`, rest: rest.replace(conc[0], " "), notes, clarify };
  const withUnit = /(\d+(?:\.\d+)?(?:\/\d+)?)\s*(mg|mcg|gm|g)\b/i.exec(rest);
  if (withUnit) {
    const unit = withUnit[2].toLowerCase() === "gm" ? "g" : withUnit[2].toLowerCase();
    return { strength: `${withUnit[1]} ${unit}`, rest: rest.replace(withUnit[0], " "), notes, clarify };
  }
  const leading = /^\s*(\d+(?:\.\d+)?(?:\/\d+)?)\b(?!\s*(ml|मिली)\b)/i.exec(rest);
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
  // Explicit slot pattern ("1-0-1") is itself the frequency; quantities are kept per slot.
  const slot = SLOT_PATTERN_RE.exec(text);
  if (slot) {
    const label = slotLabel(slot[0]);
    if (label) return { value: label, clarify: [] };
    return { value: null, clarify: [{ field: "frequency", literal: slot[0], reason: "Dose pattern not recognised" }] };
  }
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

/** Medication duration in days. Symptom duration ("teen din se") and follow-up ("5 din baad") are excluded. */
export function parseDuration(text: string): number | null {
  const days = new RegExp(`\\b${NUMBER_PATTERN}\\s*(din|days?)\\b(?!\\s*(mein|me|se|baad|bad|ke\\s+baad)\\b)`, "i").exec(text);
  if (days) return toNumber(days[1]);
  const weeks = new RegExp(`\\b${NUMBER_PATTERN}\\s*(hafte|hafta|weeks?)\\b(?!\\s*(baad|bad)\\b)`, "i").exec(text);
  if (weeks) { const n = toNumber(weeks[1]); return n ? n * 7 : null; }
  const dDays = new RegExp(`${DEVANAGARI_NUMBER_PATTERN}\\s*(दिन|दिवस)(?!\\s*(में|से|बाद|नंतर))`).exec(text);
  if (dDays) return toNumber(dDays[1]);
  const dWeeks = new RegExp(`${DEVANAGARI_NUMBER_PATTERN}\\s*(हफ्ते|हफ़्ते|हफ्ता|सप्ताह|आठवडे)(?!\\s*(बाद|नंतर))`).exec(text);
  if (dWeeks) { const n = toNumber(dWeeks[1]); return n ? n * 7 : null; }
  return null;
}

/** Months have no fixed number of days: never converted, always clarified. */
const MONTH_RE = new RegExp(`(\\b${NUMBER_PATTERN}\\s*(mahine|mahina|months?)\\b|${DEVANAGARI_NUMBER_PATTERN}\\s*(महीने|महीना|महिने))`, "i");

export function parseMedicineSegment(segment: string, spokenName: string): DraftMedicine {
  const afterName = segment.slice(segment.toLowerCase().indexOf(spokenName.toLowerCase()) + spokenName.length);
  const exact = matchMedicine(spokenName);
  const exactCand = exact.status === "matched" ? exact.candidates[0] : null;
  const entry = exactCand ? catalogById(exactCand.medicineId) : null;
  const s = parseStrength(afterName, entry);
  const freq = parseFrequency(s.rest);
  const timing = parseTiming(s.rest);
  const notes = [...s.notes];
  const clarify = [...s.clarify, ...freq.clarify, ...timing.clarify];
  let strength = s.strength;
  // A verified brand product name that includes its strength ("Dolo 650") documents that strength.
  const brand = brandById(exactCand?.brandId);
  if (!strength && brand?.strengths && /\d/.test(spokenName)) {
    strength = brand.strengths.map((x) => `${x.value} ${x.unit}`).join(" + ");
    notes.push(`Strength ${strength} taken from the product name "${spokenName}" (documented by ${brand.source.publisher}). Verify.`);
  }
  let name: string = spokenName;
  if (exactCand && !exactCand.brandId) name = exactCand.display;
  else if (exactCand?.brandId) name = brand!.name;
  else name = spokenName[0].toUpperCase() + spokenName.slice(1);

  // The digits of a slot pattern ("1-0-2 goli") are per-slot quantities, never a separate "2 goli" dose.
  let dose = detectDose(s.rest.replace(SLOT_PATTERN_RE, " "));
  const badDose = !dose ? implausibleDose(afterName) : null;
  if (badDose) clarify.push({ field: "dose", literal: badDose, reason: "A number this large next to a unit is the strength, not a count. Enter the units per dose" });
  const month = MONTH_RE.exec(s.rest);
  const duration = parseDuration(s.rest);
  if (month && duration === null) clarify.push({ field: "duration_days", literal: month[0], reason: "Months have no fixed number of days. Enter the duration in days" });
  // In a slot pattern the numbers ARE the per-slot quantities: a separate "1 tablet" is only the unit.
  if (freq.value && SLOT_PATTERN_RE.test(freq.value) && !dose) dose = null;

  return refreshMatch({
    id: uid(),
    name,
    strength,
    dose,
    frequency: freq.value,
    timing: timing.value,
    duration_days: duration,
    catalogId: null,
    nameVerified: false,
    spoken: segment,
    clarify,
    notes,
    dosageForm: null,
    dosageFormSource: "unresolved",
    route: detectRoute(s.rest),
    match: { spokenName, selected: null, decision: "pending", rejected: [] },
  });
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
    const drugs = splitByDrugs(sentence);
    if (drugs.length) {
      // Words spoken before the first medicine (e.g. an unpunctuated complaint) must never be silently dropped.
      const prefix = sentence.slice(0, sentence.indexOf(drugs[0].segment)).replace(/[,\s]+$/, "").trim();
      if (/[\p{L}\p{N}]/u.test(prefix)) queue.unshift(prefix);
      for (const d of drugs) draft.medicines.push(parseMedicineSegment(d.segment, d.spoken));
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
        const med = parseMedicineSegment(sentence, unknown);
        const sugg = suggest(unknown).map((x) => x.term);
        med.notes.push(sugg.length ? `Not in the Parchi catalogue. Possible matches (suggestions only): ${sugg.join(", ")}.` : "Not in the Parchi catalogue.");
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
    notes.push("Transcript contains Devanagari. Offline preparation reads only a fixed list of Devanagari medicine names, numbers, dose, frequency, meal-timing and duration phrases — anything else stays empty. Complete missing fields manually, or use AI preparation.");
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
