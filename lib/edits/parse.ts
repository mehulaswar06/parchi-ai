/**
 * Deterministic interpretation of ADD / REMOVE doctor utterances into edit operations.
 *
 *   "Ek aur medicine add karo, Dolo 650"  -> ADD_MEDICINE (a NEW line; never replaces an existing one)
 *   "Paracetamol hata do"                 -> REMOVE_MEDICINE (explicit confirmation required in the preview)
 *
 * Medicines already in the draft are addressed only by their stable id. If the target is missing or more than one
 * line could be meant, the operation carries requiresClarification and is never applied.
 */
import { findMentions, lookupExact } from "../catalog";
import { normalizeName } from "../medicines/match";
import { parseTranscript } from "../parser";
import type { DraftMedicine, DraftState } from "../types";
import { parseCorrection } from "../correction";
import { correctionToOperation, FIELD_LABELS, type EditableField, type EditOperation, type FieldChange, type ProposedMedicine } from "./operations";
import { formsSpoken } from "../medicines/form";
import { SLOT_PATTERN_RE, slotLabel } from "../medicines/quantity";
import { parseDuration } from "../parser";
import { detectDose, FREQUENCIES, TIMINGS } from "../vocab";

const ADD_RE = /\badd\b|\bjod(o|\s*do|iye|na)\b|\b(aur|ek\s+aur)\s+(ek\s+)?(medicine|dawai|dawa|dawaai|goli|tablet)\b|\b(one\s+more|another|new)\s+(medicine|tablet|drug)\b|\bnayi\s+(dawai|medicine)\b|जोड़|ऐड|और\s*(एक\s*)?(दवा|दवाई|गोली)/i;
/** Explicit add / remove intent in what was said (shared with the Gemini validator). */
export const hasAddIntent = (t: string) => ADD_RE.test(t);
export const hasRemoveIntent = (t: string) => REMOVE_RE.test(t);
const REMOVE_RE = /\b(hata\s*(do|dijiye|dena)|hatao|remove|delete|nikal\s*(do|dijiye)|nikalo|band\s+kar\s*(do|dijiye)|cancel\s+(karo|kar\s*do))\b|हटा\s*(दो|दें|दीजिए)?|हटाओ|निकाल\s*(दो|दें)|बंद\s*कर/i;
/** Words that only express the add/remove intent — removed before the medicine itself is parsed. */
const INTENT_WORDS = /\b(add|karo|kar\s*do|kariye|kijiye|karein|jodo|jod\s*do|jodiye|ek\s+aur|aur\s+ek|one\s+more|another|new|nayi|naya|medicine|dawai|dawaai|please)\b|जोड़ो|जोड़\s*दो|ऐड\s*करो|और\s*एक|दवाई|दवा/gi;

let seq = 0;
const opId = () => `op-${Date.now().toString(36)}-${(seq++).toString(36)}`;

/**
 * Which existing line(s) the utterance refers to. A line whose written NAME is spoken wins (e.g. "Paracetamol" picks
 * the Paracetamol line, not a Dolo 650 line with the same ingredient); catalogue identity is used only when no name
 * matches. More than one result means the doctor must say which one.
 */
export function resolveTargets(text: string, d: DraftState): DraftMedicine[] {
  const t = normalizeName(text);
  const byName = d.medicines.filter((m) => m.name && m.name.trim().length >= 3 && (t.includes(normalizeName(m.name)) || findMentions(text).some((x) => normalizeName(m.name!).split(" ")[0] === normalizeName(x.spoken).split(" ")[0])));
  const found = byName.length ? byName : medicinesNamedIn(text, d);
  if (found.length < 2) return found;
  // A spoken strength ("Paracetamol 650 …") picks the one line documented with that strength.
  const nums = [...text.matchAll(/\b(\d+(?:\.\d+)?)\b/g)].map((x) => x[1]);
  const byStrength = found.filter((m) => m.strength && nums.some((n) => new RegExp(`(^|[^\\d.])${n.replace(".", "\\.")}([^\\d]|$)`).test(m.strength!)));
  return byStrength.length === 1 ? byStrength : found;
}

/** "Paracetamol 650 mg", so the doctor can tell same-named lines apart in a "which one?" question. */
export const describeLine = (m: DraftMedicine) => [m.name, m.strength].filter(Boolean).join(" ");

/** Draft lines the utterance names (by catalogue identity or by the written name). Never by position. */
export function medicinesNamedIn(text: string, d: DraftState): DraftMedicine[] {
  const found = new Map<string, DraftMedicine>();
  const lower = normalizeName(text);
  for (const mention of findMentions(text)) {
    const entry = lookupExact(mention.spoken);
    for (const m of d.medicines) {
      if ((entry && m.catalogId === entry.id) || (m.name && normalizeName(m.name).includes(normalizeName(mention.spoken)))) found.set(m.id, m);
    }
  }
  for (const m of d.medicines) if (m.name && m.name.length >= 3 && lower.includes(normalizeName(m.name))) found.set(m.id, m);
  return [...found.values()];
}

const toProposed = (m: DraftMedicine): ProposedMedicine => ({
  name: m.name ?? "", strength: m.strength, dose: m.dose, dosageForm: m.dosageForm ?? null, frequency: m.frequency,
  timing: m.timing, duration_days: m.duration_days, spoken: m.spoken.slice(0, 600),
});

export function isAddUtterance(text: string) { return ADD_RE.test(text); }
export function isRemoveUtterance(text: string) { return REMOVE_RE.test(text); }

/** ADD: parse the medicine(s) the doctor dictated after the add phrase, with the normal dictation parser. */
export function parseAddOperations(text: string, d: DraftState): EditOperation[] {
  const utterance = text.trim();
  const cleaned = utterance.replace(INTENT_WORDS, " ").replace(/\s+,/g, ",").replace(/\s{2,}/g, " ").trim();
  const meds = parseTranscript(cleaned).draft.medicines.filter((m) => m.name);
  const base = { proposedMedicine: null, fieldChanges: [], sourceUtterance: utterance.slice(0, 1000), source: "local" as const, targetMedicineId: null };
  if (!meds.length) {
    return [{ ...base, id: opId(), operation: "ADD_MEDICINE", targetName: null, requiresClarification: true, clarificationQuestion: "Which medicine should be added? Say its name, e.g. “Ek aur medicine add karo, Dolo 650”." }];
  }
  return meds.map((m) => {
    const existing = d.medicines.filter((x) => x.name && m.name && normalizeName(x.name) === normalizeName(m.name)); // same-ingredient brands are flagged by the duplicate-ingredient check, not blocked here
    const proposed = toProposed(m);
    return existing.length
      ? { ...base, id: opId(), operation: "ADD_MEDICINE" as const, targetName: m.name, proposedMedicine: proposed, requiresClarification: true,
          clarificationQuestion: `${existing[0].name} is already in this prescription. Add a second ${m.name} line, or update the existing one?` }
      : { ...base, id: opId(), operation: "ADD_MEDICINE" as const, targetName: m.name, proposedMedicine: proposed, requiresClarification: false, clarificationQuestion: null };
  });
}

/** REMOVE: exactly one existing line must be named; otherwise ask. */
export function parseRemoveOperation(text: string, d: DraftState): EditOperation {
  const utterance = text.trim();
  const named = resolveTargets(utterance, d);
  const base = { proposedMedicine: null, fieldChanges: [], sourceUtterance: utterance.slice(0, 1000), source: "local" as const, operation: "REMOVE_MEDICINE" as const, id: opId() };
  if (named.length === 1) return { ...base, targetMedicineId: named[0].id, targetName: named[0].name, requiresClarification: false, clarificationQuestion: null };
  return {
    ...base, targetMedicineId: null, targetName: null, requiresClarification: true,
    clarificationQuestion: named.length > 1
      ? `More than one medicine matches (${named.map(describeLine).join(", ")}). Which one should be removed?`
      : "Which medicine should be removed? Name it, e.g. “Paracetamol hata do”.",
  };
}

/**
 * Add/remove intent if the utterance clearly expresses one; null means "not an add/remove" (the caller falls back to
 * the field-correction interpreters). Removal wins only when no add phrase is present.
 */
export function parseAddRemove(text: string, d: DraftState): EditOperation[] | null {
  if (isAddUtterance(text)) return parseAddOperations(text, d);
  if (isRemoveUtterance(text)) return [parseRemoveOperation(text, d)];
  return null;
}

// ------------------------------------------------------------------ several operations in one utterance (parchi-ai-mtp)

const SEPARATORS = /\s*(?:\baur\b|\band\b|\bphir\b|\bthen\b|और|,|;|।)\s*/i;
/** A clause stands on its own only if it names a medicine or expresses add/remove; otherwise it continues the previous one. */
const standsAlone = (clause: string) => findMentions(clause).length > 0 || isAddUtterance(clause) || isRemoveUtterance(clause);

export function splitClauses(text: string): string[] {
  const parts = text.split(SEPARATORS).map((x) => x.trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    if (out.length && !standsAlone(p)) out[out.length - 1] = `${out[out.length - 1]} aur ${p}`;
    else out.push(p);
  }
  return out.length ? out : [text.trim()];
}

/** One field-change clause -> one operation; ambiguous targets ask "which one?" instead of guessing. */
// ------------------------------------------------------------------ one answer, several fields (parchi-ai-18x)

/** Every field value stated in a clause (only explicit phrases; nothing inferred). */
export function extractFieldValues(clause: string): FieldChange[] {
  const out: FieldChange[] = [];
  const add = (field: EditableField, value: string | number, after: string) => out.push({ field, label: FIELD_LABELS[field], before: "—", after, value });
  const slot = SLOT_PATTERN_RE.exec(clause);
  const withoutSlot = clause.replace(SLOT_PATTERN_RE, " ");
  const dose = detectDose(withoutSlot);
  if (dose) add("dose", dose, dose);
  const freq = slot ? slotLabel(slot[0]) : FREQUENCIES.find((f) => f.patterns.some((p) => p.test(clause)))?.label ?? null;
  if (freq) add("frequency", freq, freq);
  const days = parseDuration(clause);
  if (days) add("duration_days", days, `${days} days`);
  const timing = TIMINGS.find((t) => t.patterns.some((p) => p.test(clause)));
  if (timing) add("timing", timing.label, timing.label);
  const strength = /(\d+(?:\.\d+)?)\s*(mg|mcg|g)\b(?:\s*(?:\/|per)\s*(\d+(?:\.\d+)?)\s*ml\b)?/i.exec(clause);
  if (strength) { const v = `${strength[1]} ${strength[2].toLowerCase()}${strength[3] ? `/${strength[3]} ml` : ""}`; add("strength", v, v); }
  const forms = formsSpoken(clause).map((f) => f.form);
  if (forms.length === 1 && !dose) add("dosageForm", forms[0], forms[0]); // "ek goli" already sets the form via the dose
  return out;
}

/** Open questions per medicine id (field names), as produced by the clarification panel. */
export type OpenFields = Record<string, string[]>;

/**
 * Which line an answer without a medicine name is meant for: the only line whose OPEN questions include the fields
 * the doctor just stated, else the only line in the draft. Anything else is ambiguous.
 */
function contextTarget(d: DraftState, stated: EditableField[], open: OpenFields | undefined): DraftMedicine | null {
  if (open) {
    const ids = Object.entries(open).filter(([, fields]) => stated.some((f) => fields.includes(f))).map(([id]) => id);
    if (ids.length === 1) return d.medicines.find((m) => m.id === ids[0]) ?? null;
    if (ids.length > 1) return null;
  }
  return d.medicines.length === 1 ? d.medicines[0] : null;
}

/** Several stated values for one medicine -> ONE previewed multi-field operation; null if fewer than two values. */
function multiFieldOperation(clause: string, d: DraftState, targets: DraftMedicine[], open?: OpenFields): EditOperation | null {
  if (/\bnahi\b|\bnahin\b|\bnot\b|\binstead\s+of\b|नहीं|नाही/i.test(clause)) return null; // "X nahi, Y" keeps the old-value check
  const values = extractFieldValues(clause);
  if (values.length < 2) return null;
  const target = targets.length === 1 ? targets[0] : targets.length === 0 ? contextTarget(d, values.map((v) => v.field), open) : null;
  const base = { id: opId(), operation: "UPDATE_MEDICINE" as const, proposedMedicine: null, sourceUtterance: clause.slice(0, 1000), source: "local" as const };
  if (!target) {
    return { ...base, targetMedicineId: null, targetName: null, fieldChanges: [], requiresClarification: true,
      clarificationQuestion: "Which medicine are these details for? Name it, e.g. “Paracetamol ek goli, din mein do baar, paanch din”." };
  }
  const shown = (v: unknown, f: EditableField) => (v === null || v === undefined || v === "" ? "—" : f === "duration_days" ? `${v} days` : String(v));
  const changes = values
    .map((c) => ({ ...c, before: shown((target as unknown as Record<string, unknown>)[c.field], c.field) }))
    .filter((c) => c.before !== c.after);
  if (!changes.length) return null;
  return { ...base, targetMedicineId: target.id, targetName: target.name, fieldChanges: changes, requiresClarification: false, clarificationQuestion: null };
}

function updateOperation(clause: string, d: DraftState, open?: OpenFields): EditOperation {
  const targets = resolveTargets(clause, d);
  const multi = multiFieldOperation(clause, d, targets, open);
  if (multi) return multi;
  if (targets.length > 1) {
    return {
      id: opId(), operation: "UPDATE_MEDICINE", targetMedicineId: null, targetName: null, proposedMedicine: null, fieldChanges: [],
      sourceUtterance: clause.slice(0, 1000), source: "local", requiresClarification: true,
      clarificationQuestion: `More than one medicine matches (${targets.map(describeLine).join(", ")}). Which one should change? Say it with its strength, e.g. “${describeLine(targets[0])} …”.`,
    };
  }
  const scoped = targets.length === 1 ? { ...d, medicines: [targets[0], ...d.medicines.filter((m) => m.id !== targets[0].id)] } : d;
  return correctionToOperation({ ...parseCorrection(clause, scoped), source: "local" }, clause, d);
}

/**
 * Deterministic interpretation of a doctor utterance into INDEPENDENT edit operations, e.g.
 * "Paracetamol teen baar kar do aur cetirizine add karo" -> [UPDATE frequency, ADD cetirizine].
 * Each operation is previewed and applied or rejected on its own.
 */
export function parseEditUtterance(text: string, d: DraftState, opts: { openFields?: OpenFields } = {}): EditOperation[] {
  const ops: EditOperation[] = [];
  for (const clause of splitClauses(text)) {
    const ar = parseAddRemove(clause, d);
    if (ar) ops.push(...ar);
    else ops.push(updateOperation(clause, d, opts.openFields));
  }
  return ops;
}
