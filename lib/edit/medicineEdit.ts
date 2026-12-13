import { findMentions, lookupExact } from "../catalog";
import { parseTranscript, uid } from "../parser";
import type { DraftMedicine, DraftState } from "../types";
import { EditOperationSchema, type EditOperation } from "./operations";

/**
 * Deterministic reading of a spoken/typed "add a medicine" / "remove a medicine" utterance into ONE EditOperation.
 * It never applies anything: the result is previewed (previewEditOperations) and the doctor approves it.
 *  - ADD builds a NEW row (new stable id) from the dictated medicine; the existing rows are never touched.
 *  - REMOVE targets one existing row by its stable id and is not applied without an explicit confirmation.
 * Returns null when the utterance is neither (so the caller falls through to the normal field correction).
 */
export type MedicineEditParse =
  | { ok: true; kind: "add" | "remove"; operation: EditOperation; medName: string }
  | { ok: false; kind: "add" | "remove"; error: string };

export const REMOVE_RE = /\b(hata\w*|hatao|nikal\w*|remove|delete|drop)\b|हटा|निकाल/i;
export const ADD_RE = /\b(add|jod\s*(?:o|do|na|dena)?|jodo|daal\w*|ek\s+aur\s+(?:medicine|dawai|dawa|dava|goli|tablet)|aur\s+ek\s+(?:medicine|dawai|dawa|dava)|one\s+more\s+medicine|another\s+medicine|new\s+medicine|naya\s+medicine)\b|जोड़|जोड|डाल/i;

/** Draft lines the utterance names: by verified catalogue entry, or by the name as it appears in the draft. */
export function namedLines(text: string, d: DraftState): DraftMedicine[] {
  const lower = text.toLowerCase();
  const hits = new Map<string, DraftMedicine>();
  for (const mention of findMentions(text)) {
    const entry = lookupExact(mention.spoken);
    for (const m of d.medicines) {
      if ((entry && m.catalogId === entry.id) || (m.name && m.name.toLowerCase().includes(mention.spoken.toLowerCase()))) hits.set(m.id, m);
    }
  }
  for (const m of d.medicines) if (m.name && lower.includes(m.name.toLowerCase())) hits.set(m.id, m);
  return [...hits.values()];
}

export function parseMedicineEdit(text: string, d: DraftState, opts: { newId?: () => string } = {}): MedicineEditParse | null {
  const t = text.trim();
  if (!t) return null;
  const wantsRemove = REMOVE_RE.test(t);
  const wantsAdd = ADD_RE.test(t);
  if (!wantsRemove && !wantsAdd) return null;
  if (wantsRemove && wantsAdd) return { ok: false, kind: "remove", error: "That sounds like more than one change (add and remove). Say one change at a time — nothing was changed." };

  if (wantsRemove) {
    const hits = namedLines(t, d);
    if (!d.medicines.length) return { ok: false, kind: "remove", error: "There are no medicines in the draft to remove." };
    if (hits.length === 0) return { ok: false, kind: "remove", error: "Which medicine should be removed? Name one that is in the draft, e.g. “Paracetamol hata do”. Nothing was changed." };
    if (hits.length > 1) return { ok: false, kind: "remove", error: `More than one line matches (${hits.map((m) => m.name ?? "unnamed").join(", ")}). Say which one to remove — nothing was changed.` };
    const target = hits[0];
    const operation = EditOperationSchema.parse({ operation: "REMOVE_MEDICINE", targetMedicineId: target.id, sourceUtterance: t.slice(0, 500) });
    return { ok: true, kind: "remove", operation, medName: target.name ?? "this medicine" };
  }

  const parsed = parseTranscript(t).draft.medicines;
  if (parsed.length === 0) return { ok: false, kind: "add", error: "Which medicine should be added? Say its name, e.g. “Ek aur medicine add karo, Dolo 650”. Nothing was changed." };
  if (parsed.length > 1) return { ok: false, kind: "add", error: "More than one medicine was named. Add one medicine at a time — nothing was changed." };
  const p = parsed[0];
  // The dosage form is deliberately NOT proposed: apply derives it from the dictation or the verified product, else leaves it unresolved.
  const operation = EditOperationSchema.parse({
    operation: "ADD_MEDICINE",
    targetMedicineId: null,
    proposedMedicine: { id: (opts.newId ?? uid)(), name: p.name, strength: p.strength, dose: p.dose, dosageForm: null, frequency: p.frequency, timing: p.timing, duration_days: p.duration_days },
    sourceUtterance: (p.spoken || t).slice(0, 500),
  });
  return { ok: true, kind: "add", operation, medName: p.name ?? "" };
}
