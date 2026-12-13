/**
 * Consolidated clarification list — ONE place for every unresolved required field, grouped by medicine.
 *
 * Built from the validation blockers themselves (single source of truth): a question exists exactly while its blocker
 * exists, so resolving a value removes the question immediately and nothing already settled (by explicit dictation
 * or a verified catalogue match) is ever asked. Each question carries its current value, provenance and the choices
 * the app can offer without inventing anything (catalogue candidates, documented forms, standard vocabulary).
 */
import { viewMatch } from "../medicines/draftMatch";
import { FORM_SOURCE_LABEL, resolveForm } from "../medicines/form";
import { STRENGTH_NEEDS_DOCTOR, STRENGTH_SUGGESTION_LABEL, strengthSuggestions } from "../medicines/strengths";
import type { DraftMedicine, DraftState } from "../types";
import { blockers, validateDraft, type Issue } from "../validate";
import { DOSE_PRESETS, FREQUENCIES } from "../vocab";

export type ClarifyField = "identity" | "dosageForm" | "strength" | "dose" | "frequency" | "duration_days" | "timing" | "other";
export interface ClarifyChoice { label: string; value: string | number; kind: "candidate" | "documented" | "vocabulary"; note?: string }
export interface ClarifyItem {
  key: string; // stable per medicine + field
  medId: string | null;
  field: ClarifyField;
  label: string;
  current: string; // what the draft holds now ("—" if empty)
  provenance: string;
  messages: string[]; // the underlying blocker messages
  ackKeys: string[]; // blockers the doctor may resolve by explicit acknowledgement (e.g. intended duplicate ingredient)
  choices: ClarifyChoice[];
  manual: "text" | "number" | "none";
  voiceExample: string | null;
}
export interface ClarifyGroup { medId: string | null; title: string; items: ClarifyItem[] }

const LABEL: Record<ClarifyField, string> = {
  identity: "Medicine identity", dosageForm: "Dosage form", strength: "Product strength", dose: "Units per dose",
  frequency: "Frequency", duration_days: "Duration", timing: "Food timing", other: "Needs review",
};

/** Which question a blocker belongs to. */
function fieldOf(issue: Issue): ClarifyField {
  const k = issue.key;
  if (/-(name|unrecognised|match-confirm)$/.test(k) || k.endsWith("-clarify-name")) return "identity";
  if (/-form(-conflict)?$/.test(k)) return "dosageForm";
  if (/-strength(-conflict)?$/.test(k) || k.endsWith("-clarify-strength")) return "strength";
  if (/-(dose|qty-conflict)$/.test(k) || k.endsWith("-clarify-dose")) return "dose";
  if (k.endsWith("-frequency") || k.endsWith("-clarify-frequency")) return "frequency";
  if (k.endsWith("-duration_days") || k.endsWith("-clarify-duration_days")) return "duration_days";
  if (k.endsWith("-clarify-timing")) return "timing";
  return "other";
}

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));

function doseChoices(m: DraftMedicine): ClarifyChoice[] {
  const form = m.dosageForm;
  const fits = (p: string) => !form ? true
    : form === "tablet" ? /tablet/.test(p)
    : form === "capsule" ? /capsule/.test(p)
    : form === "sachet" ? /sachet/.test(p)
    : ["syrup", "suspension", "oral liquid", "drops"].includes(form) ? /ml/.test(p) : false;
  return DOSE_PRESETS.filter(fits).map((p) => ({ label: p, value: p, kind: "vocabulary" as const }));
}

function itemFor(field: ClarifyField, m: DraftMedicine | null, issues: Issue[]): ClarifyItem {
  const base = { key: `${m?.id ?? "rx"}:${field}`, medId: m?.id ?? null, field, label: LABEL[field], messages: issues.map((i) => i.message), ackKeys: issues.filter((i) => i.ackable).map((i) => i.key), voiceExample: null as string | null };
  const literal = m?.clarify.find((c) => (field === "identity" ? c.field === "name" : c.field === field));
  const spokenNote = literal ? `Doctor said “${literal.literal}” — ${literal.reason}` : null;
  const name = m?.name ?? "this medicine";
  if (!m) return { ...base, current: "—", provenance: "Prescription-level check", choices: [], manual: "none" };
  switch (field) {
    case "identity": {
      const v = viewMatch(m);
      const cands = v.effective && !v.resolved ? [v.effective] : v.result.candidates;
      return {
        ...base, current: show(m.name),
        provenance: spokenNote ?? (v.effective ? `Exact ${v.effective.kind === "verified_brand" ? "verified brand" : "generic"} catalogue match — awaiting your confirmation` : v.result.message),
        // A generic candidate's form is NOT shown: it would imply a formulation the doctor has not chosen.
        choices: cands.filter((c) => !c.key.startsWith("family:")).map((c) => ({ label: [c.display, c.strength, c.brandId ? c.form : null].filter(Boolean).join(" · "), value: c.key, kind: "candidate" as const, note: c.sources[0] ? `Source: ${c.sources[0].publisher}` : undefined })),
        manual: "text", voiceExample: null,
      };
    }
    case "dosageForm": {
      const r = resolveForm(m, viewMatch(m).effective);
      return {
        ...base, current: show(m.dosageForm), provenance: r.conflict ?? FORM_SOURCE_LABEL[m.dosageFormSource ?? "unresolved"],
        choices: r.options.map((o) => ({ label: o.label, value: o.form, kind: o.label.includes("documented") ? "documented" as const : "vocabulary" as const })),
        manual: "none", voiceExample: `${name} syrup hai`,
      };
    }
    case "strength": {
      // Verified catalogue strengths for the exact identity + form, lowest first — never applied until chosen.
      const sug = strengthSuggestions(m, viewMatch(m).effective);
      return {
        ...base, current: show(m.strength),
        provenance: spokenNote ?? (sug.options.length ? `Not dictated · ${STRENGTH_SUGGESTION_LABEL}` : sug.reason ?? STRENGTH_NEEDS_DOCTOR),
        choices: sug.options.map((o) => ({ label: o.label, value: o.value, kind: "documented" as const, note: `${STRENGTH_SUGGESTION_LABEL}. Source: ${o.sources.map((x) => `${x.publisher} (${x.identifier})`).join("; ")}` })),
        manual: "text", voiceExample: `${name} 500 mg`,
      };
    }
    case "dose":
      return { ...base, current: show(m.dose), provenance: spokenNote ?? "Not dictated", choices: doseChoices(m), manual: "text", voiceExample: `${name} ek goli` };
    case "frequency":
      return { ...base, current: show(m.frequency), provenance: spokenNote ?? "Not dictated", choices: FREQUENCIES.map((f) => ({ label: f.label, value: f.label, kind: "vocabulary" as const })), manual: "text", voiceExample: `${name} din mein do baar` };
    case "duration_days":
      return { ...base, current: m.duration_days ? `${m.duration_days} days` : "—", provenance: spokenNote ?? "Not dictated", choices: [], manual: "number", voiceExample: `${name} paanch din` };
    case "timing":
      return { ...base, current: show(m.timing), provenance: spokenNote ?? "Not dictated", choices: [], manual: "none", voiceExample: `${name} khane ke baad` };
    default:
      return { ...base, current: "—", provenance: "Validation", choices: [], manual: "none" };
  }
}

/** Every unresolved required field, grouped by medicine (in draft order), then prescription-level items. */
export function collectClarifications(rx: { draft: DraftState; unplaced: string[]; acknowledged: string[]; parser: "deterministic" | "ai" }): ClarifyGroup[] {
  const issues = blockers(validateDraft(rx));
  const groups: ClarifyGroup[] = [];
  for (const m of rx.draft.medicines) {
    const mine = issues.filter((i) => i.medId === m.id);
    if (!mine.length) continue;
    const byField = new Map<ClarifyField, Issue[]>();
    for (const i of mine) byField.set(fieldOf(i), [...(byField.get(fieldOf(i)) ?? []), i]);
    const order: ClarifyField[] = ["identity", "dosageForm", "strength", "dose", "frequency", "duration_days", "timing", "other"];
    groups.push({ medId: m.id, title: [m.name ?? "Unnamed medicine", m.strength].filter(Boolean).join(" "), items: order.filter((f) => byField.has(f)).map((f) => itemFor(f, m, byField.get(f)!)) });
  }
  const rest = issues.filter((i) => !i.medId);
  if (rest.length) groups.push({ medId: null, title: "Prescription", items: rest.map((i) => ({ ...itemFor("other", null, [i]), key: `rx:${i.key}` })) });
  return groups;
}

export const countOpen = (groups: ClarifyGroup[]) => groups.reduce((n, g) => n + g.items.length, 0);
