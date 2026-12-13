import { confirmCandidate, rejectCandidate, viewMatch } from "../medicines/draftMatch";
import { DOSAGE_FORMS, FORM_SOURCE_LABEL, COUNTABLE_FORMS, LIQUID_FORMS, resolveForm, setFormByDoctor } from "../medicines/form";
import type { DraftMedicine, DraftState, Prescription } from "../types";
import { blockers, validateDraft, type Issue } from "../validate";
import { DOSE_PRESETS, FREQUENCIES } from "../vocab";
import { applyEditOperations, type EditField } from "./operations";
import { suggestStrengths } from "./strengthSuggestions";

/**
 * ONE consolidated list of everything the doctor still has to resolve, grouped by medicine. It is DERIVED from the current
 * blockers of validateDraft (never stored), so resolving a field removes its question on the next render and nothing is
 * ever asked that validation does not require (e.g. a form already dictated, or documented by an exact verified product).
 */
export type ClarificationField = "name" | "strength" | "dose" | "dosageForm" | "frequency" | "duration_days";
export interface ClarificationChoice {
  label: string;
  /** Opaque to the UI; pass back to resolveClarification. "match:<key>", "reject:<key>" and "verify" apply to field "name". */
  value: string;
  hint?: string;
}
export interface ClarificationItem {
  key: string;
  medId: string;
  field: ClarificationField;
  label: string;
  /** What the draft holds now (null = nothing). */
  current: string | null;
  choices: ClarificationChoice[];
  /** Where the current value / question comes from (dictation, verified product, doctor, not dictated). */
  provenance: string;
  /** The validation message that makes this a blocker. */
  message: string;
  manual: "text" | "number" | "none";
  issueKeys: string[];
  /** Strength only: "Catalogue suggestion, doctor confirmation required" when choices are catalogue options, or "Strength needs doctor confirmation" when none are compatible. */
  suggestionLabel?: string | null;
}
export interface ClarificationGroup { medId: string; medName: string; items: ClarificationItem[] }

const LABEL: Record<ClarificationField, string> = {
  name: "Medicine identity", strength: "Product strength", dose: "Units per dose", dosageForm: "Dosage form", frequency: "Frequency", duration_days: "Duration",
};
const ORDER: ClarificationField[] = ["name", "dosageForm", "strength", "dose", "frequency", "duration_days"];
const isField = (f: string | undefined): f is ClarificationField => !!f && (ORDER as string[]).includes(f);

function itemFor(m: DraftMedicine, field: ClarificationField, issues: Issue[]): ClarificationItem {
  const v = viewMatch(m);
  const form = resolveForm(m, v.effective);
  const choices: ClarificationChoice[] = [];
  let current: string | null = null;
  let provenance = "Not dictated";
  let manual: ClarificationItem["manual"] = "text";
  let suggestionLabel: string | null | undefined;

  if (field === "name") {
    current = m.name;
    provenance = m.nameVerified ? "Doctor verified as dictated" : m.match?.spokenName ? `Dictated as “${m.match.spokenName}”` : "Dictated";
    if (v.effective && v.decision !== "confirmed") choices.push({ label: `Confirm ${v.effective.display}`, value: `match:${v.effective.key}`, hint: `${v.effective.ingredients}${v.effective.strength ? `, ${v.effective.strength}` : ""} — ${v.effective.kind === "verified_brand" ? "verified brand" : "exact generic"} match` }, { label: "Reject match", value: `reject:${v.effective.key}` });
    else if (!v.effective) for (const c of v.result.candidates) if (!c.key.startsWith("family:")) choices.push({ label: c.display, value: `match:${c.key}`, hint: `${c.ingredients}${c.strength ? `, ${c.strength}` : ""} (suggestion)` });
    if (!v.resolved) choices.push({ label: "Keep name as dictated — I verify", value: "verify", hint: "Not checked against the catalogue" });
  } else if (field === "dosageForm") {
    current = m.dosageForm ?? null;
    provenance = m.dosageForm ? `${FORM_SOURCE_LABEL[m.dosageFormSource ?? "explicitly_dictated"]}${form.evidence ? ` — ${form.evidence}` : ""}` : form.conflict ? "Conflicting information" : "Not established — a generic name does not imply a tablet";
    const opts = form.options.length ? form.options : DOSAGE_FORMS.map((f) => ({ form: f, label: f }));
    for (const o of opts) choices.push({ label: o.label, value: o.form });
  } else if (field === "strength") {
    current = m.strength;
    provenance = m.strength ? "Dictated" : "Not dictated";
    // Catalogue suggestions: documented strengths of the exact verified identity + form, lowest first. Never applied until picked.
    const sug = suggestStrengths(m);
    suggestionLabel = sug.label;
    for (const o of sug.options) choices.push({ label: o.label, value: o.value, hint: `${sug.identity ?? ""} — ${o.sources.map((s) => s.publisher).join("; ")}` });
    if (sug.status === "needs_doctor" && sug.reason) provenance = `${provenance}. ${sug.reason}`;
  } else if (field === "dose") {
    current = m.dose;
    provenance = m.dose ? "Dictated" : "Not dictated";
    // Presets only for a known form: a generic medicine is never assumed to be a tablet.
    const f = m.dosageForm ?? null;
    const fits = (p: string) => (f && COUNTABLE_FORMS.includes(f) ? /tablet|capsule/.test(p) && p.includes(f) : f && LIQUID_FORMS.includes(f) ? /ml/.test(p) : f === "sachet" ? /sachet/.test(p) : false);
    for (const p of DOSE_PRESETS) if (fits(p)) choices.push({ label: p, value: p });
  } else if (field === "frequency") {
    current = m.frequency;
    provenance = m.clarify.some((c) => c.field === "frequency") ? `Ambiguous as dictated: “${m.clarify.find((c) => c.field === "frequency")!.literal}”` : m.frequency ? "Dictated" : "Not dictated";
    for (const f of FREQUENCIES) choices.push({ label: f.label, value: f.label });
  } else {
    current = m.duration_days === null ? null : `${m.duration_days} days`;
    provenance = m.duration_days === null ? (m.clarify.some((c) => c.field === "duration_days") ? "Ambiguous as dictated" : "Not dictated") : "Dictated";
    manual = "number";
    for (const n of [3, 5, 7, 10, 14]) choices.push({ label: `${n} days`, value: String(n) });
  }
  const mine = issues.filter((i) => i.medId === m.id && i.field === field);
  return { key: `${m.id}:${field}`, medId: m.id, field, label: LABEL[field], current, choices, provenance, message: mine[0]?.message ?? "", manual, issueKeys: mine.map((i) => i.key), suggestionLabel };
}

export function collectClarifications(rx: Pick<Prescription, "draft" | "unplaced" | "acknowledged" | "parser">, issues: Issue[] = validateDraft(rx)): ClarificationGroup[] {
  const open = blockers(issues).filter((i) => i.medId && isField(i.field));
  const groups: ClarificationGroup[] = [];
  rx.draft.medicines.forEach((m, idx) => {
    const fields = ORDER.filter((f) => open.some((i) => i.medId === m.id && i.field === f));
    if (!fields.length) return;
    groups.push({ medId: m.id, medName: m.name || `Medicine ${idx + 1}`, items: fields.map((f) => itemFor(m, f, open)) });
  });
  return groups;
}

/** Every blocker key shown in the panel (so the generic blocker list does not repeat them). */
export const clarifiedIssueKeys = (groups: ClarificationGroup[]) => new Set(groups.flatMap((g) => g.items.flatMap((i) => i.issueKeys)));

/**
 * Pure: resolve one item. Returns a new draft; everything derived (quantity, form, remaining blockers) follows from it.
 * Identity choices reuse the MedicinePanel helpers; other fields go through the one EditOperation apply path.
 */
export function resolveClarification(draft: DraftState, medId: string, field: ClarificationField, value: string | number | null): DraftState {
  const m = draft.medicines.find((x) => x.id === medId);
  if (!m) return draft;
  const swap = (next: DraftMedicine): DraftState => ({ ...draft, medicines: draft.medicines.map((x) => (x.id === medId ? next : x)) });
  if (field === "name" && typeof value === "string") {
    if (value.startsWith("match:")) return swap(confirmCandidate(m, value.slice(6)));
    if (value.startsWith("reject:")) return swap(rejectCandidate(m, value.slice(7)));
    if (value === "verify") return swap({ ...m, nameVerified: true });
  }
  if (field === "dosageForm") return swap(setFormByDoctor(m, typeof value === "string" && value ? value : null));
  const v = field === "duration_days" ? (value === null || value === "" ? null : Number.parseInt(String(value), 10)) : value === "" ? null : value;
  if (field === "duration_days" && (v === null || !Number.isFinite(v) || (v as number) <= 0)) return draft;
  if (v === null) return draft;
  return applyEditOperations(draft, [{ operation: "UPDATE_MEDICINE", targetMedicineId: medId, fieldChanges: [{ field: field as EditField, value: v as string | number }], sourceUtterance: "clarification panel" }]).draft;
}
