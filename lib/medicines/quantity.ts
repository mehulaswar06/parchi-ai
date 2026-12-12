/**
 * Deterministic course-quantity arithmetic for EXPLICIT doctor instructions.
 *
 *   total = units per dose × doses per day × duration (days)
 *   slot pattern (e.g. 1-0-1): total = (sum of the quantities written in each slot) × duration
 *
 * It never infers a missing value, never rounds, and never decides whether a dose is appropriate.
 * Only countable solid units (tablet, capsule) are calculated; liquids, sachets, drops, PRN,
 * tapering, irregular or unknown schedules are reported as "not calculated" with the reason.
 * Exact rational arithmetic is used, so ½ × 3 × 5 = 15/2 (shown as 7½), never 7 or 8.
 */
import { FREQUENCIES } from "../vocab";

// ------------------------------------------------------------------ exact fractions

export interface Frac { n: number; d: number }
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));
export const frac = (n: number, d = 1): Frac => { const g = gcd(n, d) || 1; return { n: n / g, d: d / g }; };
export const mul = (a: Frac, b: Frac) => frac(a.n * b.n, a.d * b.d);
export const add = (a: Frac, b: Frac) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
export const isWhole = (f: Frac) => f.d === 1;
export const toNumber = (f: Frac) => f.n / f.d;

const VULGAR: Record<string, string> = { "1/2": "½", "1/4": "¼", "3/4": "¾", "1/3": "⅓", "2/3": "⅔" };
/** 15/2 -> "7½", 1/2 -> "½", 4 -> "4", 7/3 -> "2⅓" */
export function fmtFrac(f: Frac): string {
  if (f.d === 1) return String(f.n);
  const whole = Math.floor(f.n / f.d);
  const rest = `${f.n - whole * f.d}/${f.d}`;
  const tail = VULGAR[rest] ?? (whole ? ` ${rest}` : rest);
  return `${whole || ""}${tail}`.trim();
}

/** "1", "0.5", "½", "1½", "1.5", "3/4" -> Frac (only quarter/half/third precision is accepted from decimals). */
export function parseQuantity(token: string): Frac | null {
  const t = token.trim().replace(/\s+/g, "");
  const vul = /^(\d*)([½¼¾⅓⅔])$/.exec(t);
  if (vul) {
    const part = { "½": frac(1, 2), "¼": frac(1, 4), "¾": frac(3, 4), "⅓": frac(1, 3), "⅔": frac(2, 3) }[vul[2]]!;
    return vul[1] ? add(frac(parseInt(vul[1], 10)), part) : part;
  }
  const slash = /^(\d+)\/(\d+)$/.exec(t);
  if (slash && +slash[2] > 0) return frac(+slash[1], +slash[2]);
  const dec = /^(\d+)(?:\.(\d+))?$/.exec(t);
  if (dec) {
    if (!dec[2]) return frac(parseInt(dec[1], 10));
    const v = parseFloat(t);
    for (const den of [2, 4, 3]) { const num = Math.round(v * den); if (Math.abs(num / den - v) < 1e-9) return frac(num, den); }
    return null; // e.g. 0.33 — refuse rather than approximate
  }
  return null;
}

// ------------------------------------------------------------------ dose (units per dose)

export type UnitType = "tablet" | "capsule" | "ml" | "teaspoon" | "sachet" | "drop" | "puff" | "other";
export const COUNTABLE: UnitType[] = ["tablet", "capsule"];

const UNIT_WORDS: [RegExp, UnitType][] = [
  [/^(tablets?|tabs?|goli|goliyan|गोली|गोलियाँ|गोलियां|टैबलेट)$/i, "tablet"],
  [/^(capsules?|caps?|कैप्सूल)$/i, "capsule"],
  [/^(ml|मिली|मि\.ली\.)$/i, "ml"],
  [/^(teaspoons?|tsp|chammach|चम्मच)$/i, "teaspoon"],
  [/^(sachets?|packets?|पाउच)$/i, "sachet"],
  [/^(drops?|boond|बूंद)$/i, "drop"],
  [/^(puffs?)$/i, "puff"],
];

/** Parse the doctor-confirmed dose text ("1 tablet", "½ tablet", "2 tablets", "1 capsule", "5 ml"). */
export function parseDose(dose: string | null | undefined): { qty: Frac | null; unit: UnitType | null } | null {
  if (!dose?.trim()) return null;
  const t = dose.trim().replace(/^(half|aadhi|आधी)\s+/i, "½ ");
  const m = /^(\d+(?:\.\d+)?|\d*[½¼¾⅓⅔]|\d+\/\d+)\s*(.*)$/.exec(t);
  if (!m) {
    const unitOnly = UNIT_WORDS.find(([re]) => re.test(t))?.[1] ?? null;
    return { qty: null, unit: unitOnly };
  }
  const qty = parseQuantity(m[1]);
  const unitWord = m[2].trim();
  const unit = unitWord ? UNIT_WORDS.find(([re]) => re.test(unitWord))?.[1] ?? "other" : null;
  return qty ? { qty, unit } : { qty: null, unit };
}

export function formatDose(qty: Frac, unit: UnitType): string {
  const q = fmtFrac(qty);
  if (unit === "ml") return `${q} ml`;
  const plural = toNumber(qty) > 1;
  return `${q} ${unit}${plural ? "s" : ""}`;
}

// ------------------------------------------------------------------ schedule (frequency)

export type Schedule =
  | { kind: "fixed"; dosesPerDay: number; label: string; /** Set only for an explicitly dictated hourly interval. */ intervalHours?: number }
  | { kind: "slots"; slots: Frac[]; pattern: string; label: string }
  | { kind: "prn"; label: string }
  | { kind: "irregular"; label: string }
  | { kind: "unknown"; label: string | null };

const DOSES_PER_DAY: Record<string, number> = { OD: 1, OM: 1, HS: 1, BD: 2, BD2: 2, TDS: 3, QID: 4 };
const INTERVAL_HOURS: Record<string, number> = { Q6H: 6, Q8H: 8, Q12H: 12 };
const SLOT_TOKEN = "(?:\\d+(?:\\.\\d+)?|\\d*[½¼¾])";
export const SLOT_PATTERN_RE = new RegExp(`(?<![\\d/.-])(${SLOT_TOKEN})\\s*-\\s*(${SLOT_TOKEN})\\s*-\\s*(${SLOT_TOKEN})(?:\\s*-\\s*(${SLOT_TOKEN}))?(?![\\d/.-])`);
const SLOT_NAMES = { 3: "morning–afternoon–night", 4: "morning–afternoon–evening–night" } as const;

/** Canonical frequency label for an explicit slot pattern, e.g. "1-0-1 (morning–afternoon–night)". */
export function slotLabel(pattern: string): string | null {
  const m = SLOT_PATTERN_RE.exec(pattern);
  if (!m) return null;
  const parts = m.slice(1).filter(Boolean);
  const slots = parts.map(parseQuantity);
  if (slots.some((s) => !s) || slots.every((s) => s!.n === 0) || slots.some((s) => toNumber(s!) > 10)) return null;
  return `${parts.join("-")} (${SLOT_NAMES[parts.length as 3 | 4]})`;
}

export function parseSchedule(frequency: string | null | undefined): Schedule {
  if (!frequency?.trim()) return { kind: "unknown", label: null };
  const label = frequency.trim();
  const known = FREQUENCIES.find((f) => f.label === label);
  if (known) {
    if (known.code === "SOS") return { kind: "prn", label };
    const ih = INTERVAL_HOURS[known.code];
    if (ih) return { kind: "fixed", dosesPerDay: 24 / ih, label, intervalHours: ih };
    const dpd = DOSES_PER_DAY[known.code];
    return dpd ? { kind: "fixed", dosesPerDay: dpd, label } : { kind: "unknown", label };
  }
  if (/\b(sos|prn|as needed|when needed|zarurat)\b/i.test(label)) return { kind: "prn", label };
  if (/taper|alternate|every other|weekly|week ?ly|once a week|kam kar|ghata|\bthen\b|followed by/i.test(label)) return { kind: "irregular", label };
  const m = SLOT_PATTERN_RE.exec(label);
  if (m && slotLabel(label)) {
    const parts = m.slice(1).filter(Boolean);
    return { kind: "slots", slots: parts.map((p) => parseQuantity(p)!), pattern: parts.join("-"), label };
  }
  return { kind: "unknown", label };
}

// ------------------------------------------------------------------ calculator

export type QuantityReason =
  | "missing_dose" | "missing_unit" | "missing_frequency" | "missing_duration" | "prn" | "irregular"
  | "unknown_frequency" | "unsupported_unit" | "conflict";

export type QuantityResult =
  | {
      status: "calculated";
      unit: UnitType;
      total: Frac;
      totalLabel: string; // "4 tablets", "7½ tablets"
      perDay: Frac;
      expression: string; // "1 tablet × 2 times/day × 2 days = 4 tablets"
      inputs: { unitsPerDose: string | null; slots: string | null; dosesPerDay: number | null; durationDays: number };
      /** A dose or the total involves part of a tablet: splitting suitability & dispensing quantity need doctor review. */
      splitReview: boolean;
      notes: string[];
    }
  | { status: "not_calculated"; reason: QuantityReason; message: string };

const plural = (unit: UnitType, q: Frac) => (unit === "ml" ? "ml" : toNumber(q) === 1 ? unit : `${unit}s`);
const no = (reason: QuantityReason, message: string): QuantityResult => ({ status: "not_calculated", reason, message });

export function calculateQuantity(m: { dose: string | null; frequency: string | null; duration_days: number | null; dosageForm?: string | null }): QuantityResult {
  const sched = parseSchedule(m.frequency);
  const dose = parseDose(m.dose);
  const formUnit = m.dosageForm === "tablet" || m.dosageForm === "capsule" ? (m.dosageForm as UnitType) : null;
  const formIsOther = !!m.dosageForm && !formUnit;

  if (sched.kind === "prn") return no("prn", "As-needed (SOS) medicine: no fixed course total is calculated.");
  if (sched.kind === "irregular") return no("irregular", "Tapering or irregular schedule: no fixed total is calculated.");
  if (sched.kind === "unknown") return m.frequency ? no("unknown_frequency", `Frequency "${m.frequency}" has no defined number of doses per day.`) : no("missing_frequency", "Frequency not specified.");

  // Form and dose unit must agree: never turn a liquid into tablet arithmetic, or the reverse.
  if (formIsOther && dose?.unit && COUNTABLE.includes(dose.unit)) return no("conflict", `Dose is in ${dose.unit}s but the dosage form is ${m.dosageForm}. Correct the dose or the form.`);
  if (formUnit && dose?.unit && !COUNTABLE.includes(dose.unit)) return no("conflict", `Dose is in ${dose.unit} but the dosage form is ${formUnit}. Correct the dose or the form.`);
  if (formIsOther) return no("unsupported_unit", `Totals are only calculated for tablets and capsules (form: ${m.dosageForm}).`);
  const unit: UnitType | null = dose?.unit ?? formUnit;
  if (dose?.unit && formUnit && dose.unit !== formUnit && COUNTABLE.includes(dose.unit)) return no("conflict", `Dose is in ${dose.unit}s but the dosage form is ${formUnit}.`);
  if (unit && !COUNTABLE.includes(unit)) return no("unsupported_unit", `Totals are only calculated for tablets and capsules (dose unit: ${unit}).`);
  if (!m.duration_days) return no("missing_duration", "Duration not specified — course total needs a duration.");

  const days = frac(m.duration_days);
  const notes: string[] = [];

  if (sched.kind === "slots") {
    if (!unit) return no("missing_unit", "The unit (tablet/capsule) for the slot pattern is not specified.");
    const nonZero = sched.slots.filter((s) => s.n > 0);
    if (dose?.qty && nonZero.some((s) => s.n * dose.qty!.d !== dose.qty!.n * s.d))
      return no("conflict", `Dose "${m.dose}" does not match the quantities in the pattern ${sched.pattern}. Clarify which applies.`);
    const perDay = sched.slots.reduce(add, frac(0));
    const total = mul(perDay, days);
    const split = sched.slots.some((s) => !isWhole(s)) || !isWhole(total);
    if (split) notes.push("Part-tablet quantities: confirm the product can be split and decide the dispensing quantity.");
    const totalLabel = `${fmtFrac(total)} ${plural(unit, total)}`;
    return {
      status: "calculated", unit, total, totalLabel, perDay,
      expression: `(${sched.slots.map(fmtFrac).join(" + ")}) ${plural(unit, perDay)}/day [${sched.pattern}] × ${m.duration_days} days = ${totalLabel}`,
      inputs: { unitsPerDose: dose?.qty ? fmtFrac(dose.qty) : null, slots: sched.pattern, dosesPerDay: nonZero.length, durationDays: m.duration_days },
      splitReview: split, notes,
    };
  }

  if (!dose?.qty) return no("missing_dose", "Units per dose not specified.");
  if (!unit) return no("missing_unit", `Unit of the dose "${m.dose}" is not specified.`);
  if (toNumber(dose.qty) > 10) return no("conflict", `${fmtFrac(dose.qty)} ${unit}s per dose is implausible as a count — check it is not the strength.`);
  const perDay = mul(dose.qty, frac(sched.dosesPerDay));
  const total = mul(perDay, days);
  const split = !isWhole(dose.qty) || !isWhole(total);
  if (split) notes.push(isWhole(total) ? "Part-tablet dose: confirm the product can be split." : "Course total is not a whole number of units: confirm splitting and decide the dispensing quantity.");
  const totalLabel = `${fmtFrac(total)} ${plural(unit, total)}`;
  return {
    status: "calculated", unit, total, totalLabel, perDay,
    expression: `${fmtFrac(dose.qty)} ${plural(unit, dose.qty)} × ${sched.dosesPerDay} ${sched.dosesPerDay === 1 ? "time" : "times"}/day × ${m.duration_days} ${m.duration_days === 1 ? "day" : "days"} = ${totalLabel}`,
    inputs: { unitsPerDose: fmtFrac(dose.qty), slots: null, dosesPerDay: sched.dosesPerDay, durationDays: m.duration_days },
    splitReview: split, notes,
  };
}
