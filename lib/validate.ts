import { catalogById, duplicateIngredients, suggest } from "./catalog";
import { DraftSchema } from "./schema";
import { toSchemaDraft } from "./parser";
import type { DraftState, Prescription } from "./types";

export interface Issue {
  key: string;
  level: "blocker" | "warning";
  medId?: string;
  field?: string;
  message: string;
  /** If set, the doctor can explicitly acknowledge this item to clear it. */
  ackable?: boolean;
}

const FIELD_LABEL: Record<string, string> = {
  name: "Medicine name",
  strength: "Strength",
  dose: "Prescribed dose",
  frequency: "Frequency",
  duration_days: "Duration",
  timing: "Food timing",
};

export function validateDraft(rx: Pick<Prescription, "draft" | "unplaced" | "acknowledged" | "parser">): Issue[] {
  const d: DraftState = rx.draft;
  const issues: Issue[] = [];
  const acked = new Set(rx.acknowledged);

  if (rx.parser === "ai") issues.push({ key: "ai-source", level: "warning", message: "This draft was extracted by Gemini AI. Verify every field against the source transcript." });
  if (!d.medicines.length) issues.push({ key: "no-meds", level: "warning", message: "No medicines in this draft. Add one if any were dictated." });
  if (!d.diagnosis) issues.push({ key: "no-dx", level: "warning", message: "No diagnosis / complaint recorded. Add it if the doctor dictated one." });
  if (d.follow_up_days === null) issues.push({ key: "no-fu", level: "warning", message: "No follow-up interval recorded." });

  d.medicines.forEach((m, i) => {
    const label = m.name || `Medicine ${i + 1}`;
    if (!m.name?.trim()) {
      issues.push({ key: `${m.id}-name`, level: "blocker", medId: m.id, field: "name", message: `Line ${i + 1}: medicine name is missing.` });
    } else if (!m.catalogId && !m.nameVerified) {
      const s = suggest(m.name).map((x) => x.term);
      issues.push({
        key: `${m.id}-unrecognised`, level: "blocker", medId: m.id, field: "name",
        message: `"${m.name}" is not in the demo catalog.${s.length ? ` Did you mean ${s.join(" / ")}? (suggestion only)` : ""} Pick a suggestion or verify the name as spoken.`,
      });
    }
    for (const c of m.clarify) {
      issues.push({ key: `${m.id}-clarify-${c.field}`, level: "blocker", medId: m.id, field: c.field, message: `${label}: ${c.reason} — doctor said "${c.literal}". Choose the intended ${FIELD_LABEL[c.field].toLowerCase()}.` });
    }
    for (const f of ["strength", "dose", "frequency", "duration_days"] as const) {
      if (m[f] === null || m[f] === "" ) {
        if (m.clarify.some((c) => c.field === f)) continue;
        issues.push({ key: `${m.id}-${f}`, level: "blocker", medId: m.id, field: f, message: `${label}: ${FIELD_LABEL[f].toLowerCase()} was not dictated. Enter it manually.` });
      }
    }
    if (!m.timing && !m.clarify.some((c) => c.field === "timing")) {
      const key = `${m.id}-timing`;
      if (!acked.has(key)) issues.push({ key, level: "warning", medId: m.id, field: "timing", message: `${label}: food timing was not dictated.`, ackable: true });
    }
    m.notes.forEach((n, j) => issues.push({ key: `${m.id}-note-${j}`, level: "warning", medId: m.id, message: `${label}: ${n}` }));
  });

  for (const dup of duplicateIngredients(d.medicines.map((m) => m.catalogId))) {
    const key = `dup-${dup.ingredient}-${dup.indexes.map((i) => d.medicines[i].id).join("-")}`;
    if (acked.has(key)) continue;
    const names = dup.indexes.map((i) => d.medicines[i].name).join(" and ");
    issues.push({ key, level: "blocker", message: `Duplicate active ingredient: ${names} both contain ${dup.ingredient} (per demo catalog). Remove one or acknowledge it is intended.`, ackable: true });
  }

  rx.unplaced.forEach((s, i) => {
    const key = `unplaced-${i}`;
    if (!acked.has(key)) issues.push({ key, level: "warning", message: `Not placed in draft: "${s}". Add it to the right field or acknowledge.`, ackable: true });
  });

  const schemaCheck = DraftSchema.safeParse(toSchemaDraft(d));
  if (!schemaCheck.success) issues.push({ key: "schema", level: "blocker", message: `Draft does not match the prescription schema: ${schemaCheck.error.issues[0]?.message}` });

  return issues;
}

export const blockers = (issues: Issue[]) => issues.filter((i) => i.level === "blocker");

/** Fingerprint of confirmed content: any change after confirmation invalidates it. */
export function fingerprint(d: DraftState): string {
  const s = JSON.stringify(toSchemaDraft(d));
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16).padStart(8, "0");
}

export const ingredientLabel = (catalogId: string | null) => catalogById(catalogId)?.ingredients.join(" + ") ?? null;
