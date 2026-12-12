import { findMentions, lookupExact } from "./catalog";
import { parseSchedule, slotLabel, SLOT_PATTERN_RE } from "./medicines/quantity";
import { parseDuration } from "./parser";
import type { DraftMedicine, DraftState } from "./types";
import { FREQUENCIES, TIMINGS, detectDose } from "./vocab";

/**
 * Parses a single spoken/typed correction such as
 *   "Azithromycin teen din nahi, paanch din"   or   "Din mein do baar nahi, teen baar"
 * and returns a patch for exactly ONE field of ONE matching medicine.
 * It never touches other lines and never confirms anything.
 */
export type CorrectionField = keyof DraftMedicine | "follow_up_days";
export type CorrectionResult =
  | { ok: true; medId: string | null; medName: string; field: CorrectionField; fieldLabel: string; before: string; after: string; value: unknown; source?: "gemini" | "local"; model?: string; evidence?: string; notice?: string }
  | { ok: false; error: string; clarify?: boolean; source?: "gemini" | "local"; model?: string };

function findMedicine(text: string, d: DraftState): { med: DraftMedicine | null; notice?: string; error?: string } {
  const lower = text.toLowerCase();
  for (const mention of findMentions(text)) {
    const entry = lookupExact(mention.spoken);
    const hit = (entry && d.medicines.find((m) => m.catalogId === entry.id)) ?? d.medicines.find((m) => m.name && m.name.toLowerCase().includes(mention.spoken.toLowerCase()));
    if (hit) return { med: hit };
  }
  const byName = d.medicines.find((m) => m.name && lower.includes(m.name.toLowerCase()));
  if (byName) return { med: byName };
  if (d.medicines.length === 1) return { med: d.medicines[0], notice: `No medicine was named; applied to the only medicine, ${d.medicines[0].name ?? "line 1"}.` };
  if (d.medicines.length > 1) return { med: null, error: "Which medicine? Name it in the correction, e.g. “Azithromycin teen din nahi, paanch din”." };
  return { med: null, error: "There are no medicines in the draft to correct." };
}

const fmt = (v: unknown, field: string) => (v === null || v === undefined || v === "" ? "—" : field === "duration_days" ? `${v} days` : String(v));

/** Frequency named in a phrase: explicit slot pattern first, then the standard list. */
function frequencyIn(text: string): string | null {
  const slot = SLOT_PATTERN_RE.exec(text);
  if (slot) return slotLabel(slot[0]);
  return FREQUENCIES.find((f) => f.patterns.some((p) => p.test(text)))?.label ?? null;
}
const sameFrequency = (a: string | null, b: string | null) => {
  if (!a || !b) return false;
  if (a === b) return true;
  const sa = parseSchedule(a), sb = parseSchedule(b);
  return sa.kind === "fixed" && sb.kind === "fixed" && sa.dosesPerDay === sb.dosesPerDay;
};

export function parseCorrection(text: string, d: DraftState): CorrectionResult {
  const t = text.trim();
  if (!t) return { ok: false, error: "Say or type a correction first." };
  const found = findMedicine(t, d);
  const med = found.med;
  if (!med) return { ok: false, error: found.error ?? "No medicine in the draft matches this correction." };
  const notice = found.notice;
  const name = med.name ?? "this medicine";

  // Split on "nahi"/"not"/"instead of" to get old → new. New value is what follows the negation.
  const parts = t.split(/\bnahi\b|\bnahin\b|\bnot\b|\binstead\s+of\b|नहीं|नाही/i);
  const newPart = parts.length > 1 ? parts[parts.length - 1] : t;
  const oldPart = parts.length > 1 ? parts.slice(0, -1).join(" ") : "";

  // Duration
  const newDays = parseDuration(newPart);
  if (newDays !== null) {
    const oldDays = oldPart ? parseDuration(oldPart) : null;
    if (oldDays !== null && med.duration_days !== oldDays)
      return { ok: false, error: `Correction says ${name} was ${oldDays} days, but the draft shows ${fmt(med.duration_days, "duration_days")}. Nothing changed — please check.` };
    if (med.duration_days === newDays) return { ok: false, error: `${name} is already ${newDays} days.` };
    return { ok: true, medId: med.id, medName: med.name ?? "", field: "duration_days", fieldLabel: "Duration", before: fmt(med.duration_days, "duration_days"), after: fmt(newDays, "duration_days"), value: newDays, notice };
  }

  // Frequency (incl. explicit slot patterns such as 1-0-1)
  const freq = frequencyIn(newPart);
  if (freq) {
    const oldFreq = oldPart ? frequencyIn(oldPart) : null;
    if (oldFreq && !sameFrequency(oldFreq, med.frequency))
      return { ok: false, error: `Correction says ${name} was "${oldFreq}", but the draft shows ${fmt(med.frequency, "frequency")}. Nothing changed — please check.` };
    if (med.frequency === freq) return { ok: false, error: `${name} is already ${freq}.` };
    return { ok: true, medId: med.id, medName: med.name ?? "", field: "frequency", fieldLabel: "Frequency", before: fmt(med.frequency, "frequency"), after: freq, value: freq, notice };
  }

  // Food timing
  const timing = TIMINGS.find((x) => x.patterns.some((p) => p.test(newPart)));
  if (timing) {
    if (med.timing === timing.label) return { ok: false, error: `${name} is already ${timing.label}.` };
    return { ok: true, medId: med.id, medName: med.name ?? "", field: "timing", fieldLabel: "Food timing", before: fmt(med.timing, "timing"), after: timing.label, value: timing.label, notice };
  }

  // Strength (requires an explicit unit to avoid guessing)
  const strength = /(\d+(?:\.\d+)?)\s*(mg|mcg|g|ml)\b/i.exec(newPart);
  if (strength) {
    const value = `${strength[1]} ${strength[2].toLowerCase()}`;
    return { ok: true, medId: med.id, medName: med.name ?? "", field: "strength", fieldLabel: "Strength", before: fmt(med.strength, "strength"), after: value, value, notice };
  }

  // Units per dose ("do goli", "aadhi goli", "एक गोली")
  const dose = detectDose(newPart);
  if (dose) {
    if (med.dose === dose) return { ok: false, error: `${name} is already ${dose}.` };
    return { ok: true, medId: med.id, medName: med.name ?? "", field: "dose", fieldLabel: "Units per dose", before: fmt(med.dose, "dose"), after: dose, value: dose, notice };
  }

  return { ok: false, error: `Understood the medicine (${name}) but not what to change. Try “${name} teen din nahi, paanch din”.` };
}
