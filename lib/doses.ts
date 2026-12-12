import { FREQUENCIES, frequencyByLabel } from "./vocab";

/**
 * Thin dose generator (pure, DB-free). Expands each confirmed medicine into dose rows at FIXED clock times.
 * It is not a scheduler: no timezone preferences, no meal-time adaptation, no snoozing.
 *
 * Fixed times, Asia/Kolkata (UTC+5:30, no DST):
 *   morning 08:00 · afternoon 14:00 · evening 19:00 · night 21:00
 * Frequency -> slots:
 *   OD -> morning | BD ("morning & evening") -> morning, evening | BD ("twice a day") -> morning, night
 *   TDS -> morning, afternoon, night | QID -> morning, afternoon, evening, night | HS -> night
 *   SOS (as needed) -> no doses (flagged, nothing to schedule)
 * Day 1 is the confirmation date in IST; slots already past at confirmation time are skipped. Then duration_days
 * calendar days in total (day 1 included). Unknown/ambiguous frequency or missing duration => NO doses + a flag.
 *
 * dose_events.status (text, no migration needed): pending (generated) | superseded (a newer revision replaced it)
 *   | reported_taken | reported_not_taken | help_requested (set ONLY by an explicit key press on a reminder call, one dose event
 *   per call) | no_response (a reminder call went unanswered / was not confirmed; still open, can be called again).
 * An answered call or a press-1 on the greeting never changes a dose. recordedAt is bumped on every status change; the detailed
 * trail lives in call_events (dose_reported_taken / dose_reported_not_taken / assistance_requested, payload {doseEventId}).
 */
export const DOSE_TIMES = { morning: "08:00", afternoon: "14:00", evening: "19:00", night: "21:00" } as const;
export type DoseSlot = keyof typeof DOSE_TIMES;
export const IST_OFFSET_MIN = 330;

const SLOTS_BY_CODE: Record<string, DoseSlot[]> = {
  OD: ["morning"],
  BD: ["morning", "evening"],
  BD2: ["morning", "night"],
  TDS: ["morning", "afternoon", "night"],
  QID: ["morning", "afternoon", "evening", "night"],
  HS: ["night"],
};

export interface DoseMedicineInput { id: string; name: string | null; frequency: string | null; timing?: string | null; duration_days: number | null }
export interface DoseRow { medicineId: string; scheduledAt: Date; slot: DoseSlot; dayIndex: number }
export interface DoseFlag { medicineId: string; name: string | null; reason: "unparseable_frequency" | "as_needed" | "missing_duration"; message: string }
export interface DoseGeneration { doses: DoseRow[]; flags: DoseFlag[] }

function slotsFor(frequency: string | null): DoseSlot[] | "as_needed" | null {
  if (!frequency) return null;
  const f = frequencyByLabel(frequency) ?? FREQUENCIES.find((x) => x.code === frequency.trim().toUpperCase()) ?? null;
  if (!f) return null;
  if (f.code === "SOS") return "as_needed";
  return SLOTS_BY_CODE[f.code] ?? null;
}

/** UTC instant for `hh:mm` IST on the IST calendar day that is `dayOffset` days after (y, m, d). */
function istInstant(y: number, m: number, d: number, dayOffset: number, hhmm: string): Date {
  const [hh, mm] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(y, m, d + dayOffset, hh, mm) - IST_OFFSET_MIN * 60_000);
}

export function generateDoses(medicines: DoseMedicineInput[], confirmedAt: Date): DoseGeneration {
  const doses: DoseRow[] = [];
  const flags: DoseFlag[] = [];
  const ist = new Date(confirmedAt.getTime() + IST_OFFSET_MIN * 60_000);
  const [y, m, d] = [ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()];
  const label = (x: DoseMedicineInput) => x.name ?? "a medicine";

  for (const med of medicines) {
    const slots = slotsFor(med.frequency);
    if (slots === "as_needed") { flags.push({ medicineId: med.id, name: med.name, reason: "as_needed", message: `${label(med)} is as-needed (SOS); no scheduled doses were created.` }); continue; }
    if (!slots) { flags.push({ medicineId: med.id, name: med.name, reason: "unparseable_frequency", message: `Frequency for ${label(med)} could not be understood; no doses were created.` }); continue; }
    if (!med.duration_days || !Number.isInteger(med.duration_days) || med.duration_days < 1) { flags.push({ medicineId: med.id, name: med.name, reason: "missing_duration", message: `Duration for ${label(med)} is missing; no doses were created.` }); continue; }
    for (let day = 0; day < med.duration_days; day++) {
      for (const slot of slots) {
        const at = istInstant(y, m, d, day, DOSE_TIMES[slot]);
        if (at.getTime() <= confirmedAt.getTime()) continue; // never schedule a dose in the past
        doses.push({ medicineId: med.id, scheduledAt: at, slot, dayIndex: day });
      }
    }
  }
  return { doses, flags };
}
