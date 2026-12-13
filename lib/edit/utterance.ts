import { parseCorrection } from "../correction";
import { uid } from "../parser";
import type { DraftMedicine, DraftState } from "../types";
import { ADD_RE, REMOVE_RE, namedLines, parseMedicineEdit } from "./medicineEdit";
import { EditOperationSchema, clarificationOperation, correctionToOperation, type EditField, type EditOperation } from "./operations";

/**
 * One spoken/typed utterance -> several INDEPENDENT edits (parchi-ai-mtp), e.g.
 *   "Paracetamol teen baar kar do aur cetirizine add karo"  ->  UPDATE(frequency) + ADD
 * Nothing is applied here. Every edit is previewed and applied or rejected on its own (targets are stable ids; a new row gets
 * its own id up front), and anything ambiguous becomes a QUESTION with explicit options instead of a guess:
 *   - "add X" when X is already in the draft         -> add a separate line, update the existing one, or skip
 *   - a name that matches two existing medicines     -> which one?
 *   - no medicine named, several in the draft        -> which one?
 * An UPDATE always targets an existing line by id, so it can never create a duplicate row.
 */
export interface UtteranceOption { id: string; label: string; /** null = leave it alone. */ operation: EditOperation | null }
export interface UtteranceEdit {
  key: string;
  /** The part of the utterance this edit came from. */
  text: string;
  kind: "add" | "update" | "remove" | "clarify";
  status: "ready" | "needs_choice" | "error" | "skipped";
  operation: EditOperation | null;
  question: string | null;
  options: UtteranceOption[];
  error: string | null;
  notice?: string;
  /** Set when the edit was proposed by Gemini (and re-validated deterministically). */
  source?: "gemini" | "local";
  /** The span of the utterance Gemini cited; always traceable to what was said. */
  evidence?: string;
}

/** Splits on "aur"/"and"/"phir"/"then"/"also" and sentence ends. "ek aur medicine" ("one more medicine") is not a split. */
const SPLIT_RE = /(?<!\bek)\s+(?:aur|और|phir|fir|then|also|tatha)\s+(?!(?:ek|medicine|dawai|dawa|dava)\b)|\s*[;।]\s*|\.\s+/i;
const AND_RE = /\s+and\s+/i;
const EXPLICIT_NEW_RE = /\b(ek\s+aur|aur\s+ek|another|one\s+more|new|naya|nayi|dusra|second)\b/i;

export function splitUtterance(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(SPLIT_RE)) {
    // "and" only separates two edits when one side is an add/remove ("... and add cetirizine"); otherwise it is part of a name.
    const bits = AND_RE.test(part) && part.split(AND_RE).some((b) => ADD_RE.test(b) || REMOVE_RE.test(b)) ? part.split(AND_RE) : [part];
    for (const b of bits) if (b.trim()) out.push(b.trim());
  }
  return out;
}

const STOP = new Set(["tablet", "tablets", "syrup", "capsule", "drops", "suspension", "injection", "sachet", "powder", "for", "and", "with"]);
const words = (s: string): string[] => s.toLowerCase().match(/[a-zऀ-ॿ]{3,}/g) ?? [];
const numbers = (s: string): string[] => s.match(/\d+(?:\.\d+)?/g) ?? [];

/** Draft lines a segment names: catalogue/name matches plus a shared name word ("Dolo ka duration…" -> "Dolo 650"). Narrowed by a spoken strength. */
function findTargets(seg: string, d: DraftState): DraftMedicine[] {
  const hits = new Map<string, DraftMedicine>(namedLines(seg, d).map((m) => [m.id, m]));
  const spoken = new Set(words(seg));
  for (const m of d.medicines) if (m.name && words(m.name).some((w) => !STOP.has(w) && spoken.has(w))) hits.set(m.id, m);
  let list = d.medicines.filter((m) => hits.has(m.id));
  if (list.length > 1) {
    const nums = numbers(seg);
    const narrowed = list.filter((m) => nums.some((n) => numbers(`${m.name ?? ""} ${m.strength ?? ""}`).includes(n)));
    if (narrowed.length) list = narrowed;
  }
  return list;
}

const medLabel = (m: DraftMedicine) => [m.name ?? "unnamed", m.strength && !(m.name ?? "").includes(m.strength) ? m.strength : null].filter(Boolean).join(" ");
const blank = (key: string, text: string, kind: UtteranceEdit["kind"]): UtteranceEdit => ({ key, text, kind, status: "error", operation: null, question: null, options: [], error: null });
const ready = (e: UtteranceEdit, operation: EditOperation, notice?: string): UtteranceEdit => ({ ...e, status: "ready", operation, notice });
const failed = (e: UtteranceEdit, error: string): UtteranceEdit => ({ ...e, status: "error", error });
const ask = (e: UtteranceEdit, question: string, options: UtteranceOption[]): UtteranceEdit => ({ ...e, status: "needs_choice", question, options, operation: clarificationOperation(question, null, e.text) });

function update(e: UtteranceEdit, d: DraftState): UtteranceEdit {
  const named = findTargets(e.text, d);
  const candidates = named.length ? named : d.medicines;
  if (!candidates.length) return failed(e, "There are no medicines in the draft to change.");
  const tried = candidates.map((m) => ({ m, r: parseCorrection(e.text, { ...d, medicines: [m] }) }));
  const okOnes = tried.flatMap((t) => (t.r.ok ? [{ m: t.m, r: t.r }] : []));
  if (!okOnes.length) return failed(e, tried[0].r.ok ? "Nothing to change." : tried[0].r.error);
  if (candidates.length === 1) return ready(e, correctionToOperation(okOnes[0].r, e.text), okOnes[0].r.notice);
  return ask(
    e,
    named.length ? `More than one medicine matches “${e.text}”. Which one?` : `Which medicine does “${e.text}” apply to?`,
    [
      ...okOnes.map(({ m, r }) => ({ id: m.id, label: `${medLabel(m)} — ${r.fieldLabel}: ${r.before} → ${r.after}`, operation: correctionToOperation(r, e.text) })),
      { id: "skip", label: "Neither — skip this change", operation: null },
    ],
  );
}

function remove(e: UtteranceEdit, d: DraftState): UtteranceEdit {
  if (!d.medicines.length) return failed(e, "There are no medicines in the draft to remove.");
  const named = findTargets(e.text, d);
  if (!named.length) return failed(e, "Which medicine should be removed? Name one that is in the draft. Nothing was changed.");
  const op = (m: DraftMedicine) => EditOperationSchema.parse({ operation: "REMOVE_MEDICINE", targetMedicineId: m.id, sourceUtterance: e.text.slice(0, 500) });
  if (named.length === 1) return ready(e, op(named[0]));
  return ask(e, `More than one medicine matches “${e.text}”. Which one should be removed?`, [
    ...named.map((m) => ({ id: m.id, label: `Remove ${medLabel(m)}`, operation: op(m) })),
    { id: "skip", label: "Neither — skip", operation: null },
  ]);
}

function add(e: UtteranceEdit, d: DraftState, newId: () => string): UtteranceEdit {
  const p = parseMedicineEdit(e.text, d, { newId });
  if (!p) return failed(e, "Could not read this as a medicine to add.");
  if (!p.ok) return failed(e, p.error);
  const existing = EXPLICIT_NEW_RE.test(e.text) ? [] : namedLines(e.text, d);
  if (!existing.length) return ready(e, p.operation);

  // Already in the draft: add-versus-update is ambiguous, so ask. Update options only carry what was actually dictated.
  const pm = p.operation.proposedMedicine!;
  const dictated: { field: EditField; value: string | number }[] = [];
  for (const f of ["strength", "dose", "frequency", "timing", "duration_days"] as const) if (pm[f] !== null && pm[f] !== undefined) dictated.push({ field: f, value: pm[f] as string | number });
  const options: UtteranceOption[] = [];
  for (const m of existing) {
    const changes = dictated.filter((c) => String((m as unknown as Record<string, unknown>)[c.field] ?? "") !== String(c.value));
    if (changes.length) options.push({ id: `update:${m.id}`, label: `Update the existing ${medLabel(m)}: ${changes.map((c) => `${c.field.replace("_days", "")} → ${c.value}`).join(", ")}`, operation: EditOperationSchema.parse({ operation: "UPDATE_MEDICINE", targetMedicineId: m.id, fieldChanges: changes, sourceUtterance: e.text.slice(0, 500) }) });
  }
  options.push({ id: "add", label: `Add ${p.medName || "it"} as a separate new line`, operation: p.operation }, { id: "skip", label: "Leave the prescription as it is", operation: null });
  return ask(e, `${existing.map(medLabel).join(" / ")} is already in this prescription. Update that line, or add another line?`, options);
}

export function parseUtterance(text: string, draft: DraftState, opts: { newId?: () => string } = {}): UtteranceEdit[] {
  const newId = opts.newId ?? uid;
  return splitUtterance(text).map((seg, i) => {
    const e = blank(`edit-${i}`, seg, "update");
    const wantsRemove = REMOVE_RE.test(seg), wantsAdd = ADD_RE.test(seg);
    if (wantsRemove && wantsAdd) return { ...failed({ ...e, kind: "clarify" }, "That segment asks for add and remove together. Say one change at a time — nothing was changed.") };
    if (wantsRemove) return remove({ ...e, kind: "remove" }, draft);
    if (wantsAdd) return add({ ...e, kind: "add" }, draft, newId);
    return update(e, draft);
  });
}

/** The doctor answers a question: the edit becomes ready with the chosen operation (or is skipped). */
export function chooseOption(edit: UtteranceEdit, optionId: string): UtteranceEdit {
  const o = edit.options.find((x) => x.id === optionId);
  if (edit.status !== "needs_choice" || !o) return edit;
  const kind = o.operation?.operation === "ADD_MEDICINE" ? "add" : o.operation?.operation === "REMOVE_MEDICINE" ? "remove" : "update";
  return { ...edit, kind: o.operation ? kind : edit.kind, status: o.operation ? "ready" : "skipped", operation: o.operation, question: null, options: [] };
}

/** Does this utterance need the multi-edit review (several edits, or a question) instead of the single-correction path? */
export const needsMultiEditReview = (edits: UtteranceEdit[]) => edits.length > 1 || edits.some((e) => e.status === "needs_choice");

