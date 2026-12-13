import { frequencyIn, type CorrectionResult } from "../correction";
import { formFromDose, formsSpoken } from "../medicines/form";
import { parseSchedule } from "../medicines/quantity";
import { parseDuration } from "../parser";
import type { Prescription } from "../types";
import { FREQUENCIES, detectDose } from "../vocab";
import { collectClarifications, type ClarificationField } from "./clarifications";
import { namedLines } from "./medicineEdit";

/**
 * parchi-ai-18x: ONE spoken/typed answer ("Ek goli, din mein do baar, paanch din") that resolves SEVERAL open questions of the
 * ONE medicine the doctor is answering for. It returns a single multi-field correction (primary field + the rest as `related`),
 * which the caller turns into ONE UPDATE_MEDICINE operation (correctionToOperation), previews, and applies on approval.
 *  - Only fields that are currently OPEN (validation blockers) for that medicine are filled; anything else heard is ignored and said so.
 *  - The target is fixed by the caller (its stable id). An answer that names a DIFFERENT draft medicine is rejected, never re-routed.
 *  - Ambiguity (two frequencies, form conflicting with the dose) is refused with a question instead of guessed.
 */
type AnswerField = Extract<ClarificationField, "dose" | "frequency" | "duration_days" | "strength" | "dosageForm">;
const ORDER: AnswerField[] = ["dose", "frequency", "duration_days", "strength", "dosageForm"];
const LABEL: Record<AnswerField, string> = { dose: "Units per dose", frequency: "Frequency", duration_days: "Duration", strength: "Product strength", dosageForm: "Dosage form" };
const show = (v: unknown, f: string) => (v === null || v === undefined || v === "" ? "—" : f === "duration_days" ? `${v} days` : String(v));

export function parseMultiFieldAnswer(text: string, rx: Pick<Prescription, "draft" | "unplaced" | "acknowledged" | "parser">, medId: string): CorrectionResult {
  const t = text.trim();
  const med = rx.draft.medicines.find((m) => m.id === medId);
  if (!med) return { ok: false, source: "local", error: "That medicine is no longer in the draft. Nothing was changed." };
  const name = med.name ?? "this medicine";
  if (!t) return { ok: false, source: "local", error: "Say or type the answer first." };

  const others = namedLines(t, rx.draft).filter((m) => m.id !== medId);
  if (others.length)
    return { ok: false, source: "local", clarify: true, error: `You are answering for ${name}, but the answer names ${others.map((m) => m.name ?? "another medicine").join(", ")}. Nothing was changed — answer for one medicine at a time.` };

  const open = new Set<string>(collectClarifications(rx).find((g) => g.medId === medId)?.items.map((i) => i.field) ?? []);
  if (!ORDER.some((f) => open.has(f))) return { ok: false, source: "local", error: `Nothing is left to clarify for ${name}.` };

  // What was said. Each detector only returns something that was actually spoken.
  const heard: Partial<Record<AnswerField, string | number>> = {};
  const freqHits = FREQUENCIES.filter((f) => f.patterns.some((p) => p.test(t)));
  const distinct = new Set(freqHits.map((f) => { const sc = parseSchedule(f.label); return sc.kind === "fixed" ? `x${sc.dosesPerDay}` : f.label; }));
  if (distinct.size > 1) return { ok: false, source: "local", clarify: true, error: `More than one frequency was heard for ${name} (${freqHits.map((f) => f.label).join(" / ")}). Say it once. Nothing was changed.` };
  const freq = frequencyIn(t);
  if (freq) heard.frequency = freq;
  const dose = detectDose(t);
  if (dose) heard.dose = dose;
  const days = parseDuration(t);
  if (days) heard.duration_days = days;
  const strength = /(\d+(?:\.\d+)?)\s*(mg|mcg|g|ml)\b/i.exec(t);
  if (strength) heard.strength = `${strength[1]} ${strength[2].toLowerCase()}`;
  const form = formsSpoken(t)[0]?.form;
  if (form) heard.dosageForm = form;

  // A dose word implies a form ("goli" = tablet). It must agree with the form stated/established; never silently switch the form.
  const impliedForm = dose ? formFromDose(dose) : null;
  if (impliedForm) {
    const spoken = heard.dosageForm as string | undefined;
    if (spoken && spoken !== impliedForm) return { ok: false, source: "local", clarify: true, error: `The dose (${dose}) and the form (${spoken}) do not match for ${name}. Nothing was changed — please say it again.` };
    if (med.dosageForm && !open.has("dosageForm") && med.dosageForm !== impliedForm) return { ok: false, source: "local", clarify: true, error: `${name} is a ${med.dosageForm}, but “${dose}” means a ${impliedForm}. Nothing was changed — say the dose for a ${med.dosageForm} or fix the form first.` };
  }

  const same = (f: AnswerField) => String(heard[f]) === String(med[f] ?? "");
  const fill = ORDER.filter((f) => open.has(f) && heard[f] !== undefined && !same(f));
  const ignored = ORDER.filter((f) => heard[f] !== undefined && !fill.includes(f));
  if (!fill.length) return { ok: false, source: "local", clarify: true, error: `Nothing in that answer matches what is still open for ${name} (${[...open].join(", ")}). Nothing was changed.` };

  const row = (f: AnswerField) => ({ field: f, fieldLabel: LABEL[f], before: show(med[f], f), after: show(heard[f], f), value: heard[f] as unknown });
  const [primary, ...rest] = fill.map(row);
  const left = ORDER.filter((f) => open.has(f) && !fill.includes(f));
  const notes = [
    ignored.length ? `Also heard ${ignored.map((f) => LABEL[f].toLowerCase()).join(", ")}, which is not an open question for ${name}, so it was ignored.` : null,
    left.length ? `Still to clarify for ${name}: ${left.map((f) => LABEL[f].toLowerCase()).join(", ")}.` : null,
  ].filter(Boolean).join(" ");
  return { ok: true, source: "local", medId, medName: name, ...primary, related: rest, notice: notes || undefined, evidence: t };
}
