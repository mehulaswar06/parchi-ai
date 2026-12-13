import { pendingSymptoms, confirmedSymptoms } from "./consultation";
import { duplicateIngredients } from "./catalog";
import { viewMatch } from "./medicines/draftMatch";
import { resolveForm } from "./medicines/form";
import { calculateQuantity, parseSchedule } from "./medicines/quantity";
import { ingredientById, medicineById } from "./medicines/registry";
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
  dose: "Units per dose",
  frequency: "Frequency",
  duration_days: "Duration",
  timing: "Food timing",
};

export function validateDraft(rx: Pick<Prescription, "draft" | "unplaced" | "acknowledged" | "parser">): Issue[] {
  const d: DraftState = rx.draft;
  const issues: Issue[] = [];
  const acked = new Set(rx.acknowledged);

  if (rx.parser === "ai") issues.push({ key: "ai-source", level: "warning", message: "This draft was prepared by AI. Verify every field against the dictation." });
  if (!d.medicines.length) issues.push({ key: "no-meds", level: "warning", message: "No medicines in this draft. Add one if any were dictated." });
  if (!d.diagnosis) issues.push({ key: "no-dx", level: "warning", message: "No diagnosis / complaint recorded. Add it if the doctor dictated one." });
  if (d.follow_up_days === null) issues.push({ key: "no-fu", level: "warning", message: "No follow-up interval recorded." });

  const pending = pendingSymptoms(d);
  if (pending.length) issues.push({ key: "symptoms-unreviewed", level: "blocker", field: "symptoms", message: `${pending.length} consultation symptom(s) are still unreviewed. Confirm each one, edit it, or remove it. Unconfirmed symptoms are never signed.` });
  if ((d.symptoms ?? []).some((s) => s.status === "confirmed" && !s.text.trim())) issues.push({ key: "symptoms-empty", level: "blocker", field: "symptoms", message: "A confirmed symptom has no text. Fill it in or remove it." });

  d.medicines.forEach((m, i) => {
    const label = m.name || `Medicine ${i + 1}`;
    if (!m.name?.trim()) {
      issues.push({ key: `${m.id}-name`, level: "blocker", medId: m.id, field: "name", message: `Line ${i + 1}: medicine name is missing.` });
    } else {
      // Identity must be resolved by the doctor: confirm a catalogue match, choose a candidate, or verify as spoken.
      const v = viewMatch(m);
      if (!v.resolved) {
        if (v.effective) {
          const proposed = m.dosageFormSource === "verified_catalogue_inference" && m.dosageForm ? ` and its documented form: ${m.dosageForm}` : "";
          issues.push({ key: `${m.id}-match-confirm`, level: "blocker", medId: m.id, field: "name", message: `${label}: confirm the catalogue match — ${v.effective.display} (${v.effective.ingredients}${v.effective.strength ? `, ${v.effective.strength}` : ""})${proposed} — or reject it.` });
        } else {
          const why = v.decision === "rejected" ? `You rejected the catalogue match for "${m.name}".`
            : v.result.status === "unknown" ? `"${m.name}" is not in the Parchi catalogue.`
            : v.result.status === "ambiguous" ? `"${m.name}" matches more than one product.`
            : `"${m.name}" is not an exact catalogue name.`;
          const s = v.result.candidates.map((c) => c.display);
          issues.push({ key: `${m.id}-unrecognised`, level: "blocker", medId: m.id, field: "name", message: `${why}${s.length ? ` Candidates: ${s.join(" / ")} (suggestions only).` : ""} Choose a candidate, correct the name, or verify the name as spoken.` });
        }
      }
      const st = v.effective ? viewMatch({ ...m, match: undefined, nameVerified: false }).result.strength : null;
      if (v.effective && st?.status === "conflict") issues.push({ key: `${m.id}-strength-conflict`, level: "blocker", medId: m.id, field: "strength", message: `${label}: ${st.message}` });
      else if (v.effective && st?.status === "not_in_catalogue" && !acked.has(`${m.id}-strength-unverified`))
        issues.push({ key: `${m.id}-strength-unverified`, level: "warning", medId: m.id, field: "strength", message: `${label}: ${st.message}`, ackable: true });
    }
    for (const c of m.clarify) {
      issues.push({ key: `${m.id}-clarify-${c.field}`, level: "blocker", medId: m.id, field: c.field, message: `${label}: ${c.reason} — doctor said "${c.literal}". Choose the intended ${FIELD_LABEL[c.field].toLowerCase()}.` });
    }
    // In an explicit slot pattern (1-0-2) the per-slot quantities ARE the dose; only the unit must be known.
    const slotDose = parseSchedule(m.frequency).kind === "slots" && (m.dosageForm === "tablet" || m.dosageForm === "capsule");
    for (const f of ["strength", "dose", "frequency", "duration_days"] as const) {
      if (f === "dose" && slotDose) continue;
      if (m[f] === null || m[f] === "" ) {
        if (m.clarify.some((c) => c.field === f)) continue;
        issues.push({ key: `${m.id}-${f}`, level: "blocker", medId: m.id, field: f, message: `${label}: ${FIELD_LABEL[f].toLowerCase()} was not dictated. Enter it manually.` });
      }
    }
    if (!m.timing && !m.clarify.some((c) => c.field === "timing")) {
      const key = `${m.id}-timing`;
      if (!acked.has(key)) issues.push({ key, level: "warning", medId: m.id, field: "timing", message: `${label}: food timing was not dictated.`, ackable: true });
    }
    // Dosage form: asked ONCE, only when neither speech, the doctor, nor the exact verified product establishes it.
    const form = resolveForm(m, viewMatch(m).effective);
    if (form.conflict) issues.push({ key: `${m.id}-form-conflict`, level: "blocker", medId: m.id, field: "dosageForm", message: `${label}: ${form.conflict}` });
    else if (!m.dosageForm) issues.push({ key: `${m.id}-form`, level: "blocker", medId: m.id, field: "dosageForm", message: `${label}: dosage form — tablet, syrup or another form?` });
    const q = calculateQuantity(m);
    if (q.status === "calculated" && q.splitReview && !acked.has(`${m.id}-split`))
      issues.push({ key: `${m.id}-split`, level: "warning", medId: m.id, field: "dose", message: `${label}: ${q.expression}. ${q.notes.join(" ")}`, ackable: true });
    if (q.status === "not_calculated" && q.reason === "conflict")
      issues.push({ key: `${m.id}-qty-conflict`, level: "blocker", medId: m.id, field: "dose", message: `${label}: ${q.message}` });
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
  // Doctor-confirmed symptoms are signed content; with none, the fingerprint is unchanged from before this feature.
  const sym = confirmedSymptoms(d);
  const s = JSON.stringify(sym.length ? { ...toSchemaDraft(d), symptoms: sym.map((x) => ({ t: x.text.trim(), e: x.evidence.map((e) => `${e.turn}:${e.quote}`) })) } : toSchemaDraft(d));
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16).padStart(8, "0");
}

export const ingredientLabel = (catalogId: string | null) => medicineById(catalogId)?.ingredientIds.map((i) => ingredientById(i)?.name ?? i).join(" + ") ?? null;
