import { findInText } from "./catalog";
import { parseDuration } from "./parser";
import type { DraftMedicine, DraftState } from "./types";
import { FREQUENCIES, NUMBER_PATTERN, TIMINGS, toNumber } from "./vocab";

/**
 * Parses a single spoken/typed correction such as
 *   "Azithromycin teen din nahi, paanch din"
 * and returns a patch for exactly ONE field of ONE matching medicine.
 * It never touches other lines and never confirms anything.
 */
export type CorrectionField = keyof DraftMedicine | "follow_up_days";
export type CorrectionResult =
  | { ok: true; medId: string | null; medName: string; field: CorrectionField; fieldLabel: string; before: string; after: string; value: unknown; source?: "gemini" | "local"; model?: string; evidence?: string; notice?: string }
  | { ok: false; error: string; clarify?: boolean; source?: "gemini" | "local"; model?: string };

function findMedicine(text: string, d: DraftState): DraftMedicine | null {
  const hit = findInText(text);
  const lower = text.toLowerCase();
  return (
    d.medicines.find((m) => hit && m.catalogId === hit.entry.id) ??
    d.medicines.find((m) => m.name && lower.includes(m.name.toLowerCase())) ??
    null
  );
}

const fmt = (v: unknown, field: string) => (v === null || v === undefined || v === "" ? "—" : field === "duration_days" ? `${v} days` : String(v));

export function parseCorrection(text: string, d: DraftState): CorrectionResult {
  const t = text.trim();
  if (!t) return { ok: false, error: "Say or type a correction first." };
  const med = findMedicine(t, d);
  if (!med) return { ok: false, error: "No medicine in the draft matches this correction. Name the medicine, e.g. “Azithromycin teen din nahi, paanch din”." };

  // Split on "nahi"/"not"/"instead of" to get old → new. New value is what follows the negation.
  const parts = t.split(/\bnahi\b|\bnahin\b|\bnot\b|\binstead\s+of\b/i);
  const newPart = parts.length > 1 ? parts[parts.length - 1] : t;
  const oldPart = parts.length > 1 ? parts.slice(0, -1).join(" ") : "";

  // Duration
  const newDays = parseDuration(newPart);
  if (newDays !== null) {
    const oldDays = oldPart ? parseDuration(oldPart) : null;
    if (oldDays !== null && med.duration_days !== oldDays)
      return { ok: false, error: `Correction says ${med.name} was ${oldDays} days, but the draft shows ${fmt(med.duration_days, "duration_days")}. Nothing changed — please check.` };
    if (med.duration_days === newDays) return { ok: false, error: `${med.name} is already ${newDays} days.` };
    return { ok: true, medId: med.id, medName: med.name ?? "", field: "duration_days", fieldLabel: "Duration", before: fmt(med.duration_days, "duration_days"), after: fmt(newDays, "duration_days"), value: newDays };
  }

  // Frequency
  const freq = FREQUENCIES.find((f) => f.patterns.some((p) => p.test(newPart)));
  if (freq) {
    if (med.frequency === freq.label) return { ok: false, error: `${med.name} is already ${freq.label}.` };
    return { ok: true, medId: med.id, medName: med.name ?? "", field: "frequency", fieldLabel: "Frequency", before: fmt(med.frequency, "frequency"), after: freq.label, value: freq.label };
  }

  // Food timing
  const timing = TIMINGS.find((x) => x.patterns.some((p) => p.test(newPart)));
  if (timing) {
    if (med.timing === timing.label) return { ok: false, error: `${med.name} is already ${timing.label}.` };
    return { ok: true, medId: med.id, medName: med.name ?? "", field: "timing", fieldLabel: "Food timing", before: fmt(med.timing, "timing"), after: timing.label, value: timing.label };
  }

  // Strength (requires an explicit unit to avoid guessing)
  const strength = /(\d+(?:\.\d+)?)\s*(mg|mcg|g|ml)\b/i.exec(newPart);
  if (strength) {
    const value = `${strength[1]} ${strength[2].toLowerCase()}`;
    return { ok: true, medId: med.id, medName: med.name ?? "", field: "strength", fieldLabel: "Strength", before: fmt(med.strength, "strength"), after: value, value };
  }

  // Dose
  const dose = new RegExp(`${NUMBER_PATTERN}\\s+(goli|tablets?)`, "i").exec(newPart);
  if (dose) {
    const n = toNumber(dose[1]);
    const value = n === 1 ? "1 tablet" : `${n} tablets`;
    return { ok: true, medId: med.id, medName: med.name ?? "", field: "dose", fieldLabel: "Prescribed dose", before: fmt(med.dose, "dose"), after: value, value };
  }

  return { ok: false, error: `Understood the medicine (${med.name}) but not what to change. Try “${med.name} teen din nahi, paanch din”.` };
}
