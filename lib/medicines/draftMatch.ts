import type { DraftMedicine } from "../types";
import { applyForm } from "./form";
import { candidateByKey, matchMedicine, type MatchCandidate, type MatchResult } from "./match";

/**
 * Bridges the deterministic matcher and a draft medicine line.
 * `catalogId` is the verified catalogue reference used everywhere else (duplicate-ingredient check,
 * ingredient display, snapshot). It is set ONLY by an exact generic/brand match or by the doctor's choice —
 * never by a fuzzy suggestion.
 */
export interface MatchView {
  result: MatchResult;
  /** Candidate currently in effect (exact automatic match, or the doctor's confirmed choice). */
  effective: MatchCandidate | null;
  decision: "pending" | "confirmed" | "rejected";
  /** True when the doctor confirmed the identity (catalogue choice or "verify as spoken"). */
  resolved: boolean;
}

export function viewMatch(m: Pick<DraftMedicine, "name" | "strength" | "match" | "nameVerified" | "catalogId">): MatchView {
  const result = matchMedicine(m.name ?? "", m.strength, { exclude: m.match?.rejected });
  const decision = m.match?.decision ?? "pending";
  let effective: MatchCandidate | null = null;
  if (decision === "confirmed" && m.match?.selected) effective = candidateByKey(m.match.selected, m.strength);
  else if (decision !== "rejected" && result.status === "matched") effective = result.candidates[0];
  return { result, effective, decision, resolved: (decision === "confirmed" && !!effective) || m.nameVerified };
}

/** Recompute catalogId + match after the name/strength changed (or on creation). Keeps the original spoken name and rejections. */
export function refreshMatch<T extends DraftMedicine>(m: T, opts: { keepDecision?: boolean } = {}): T {
  const prev = m.match;
  const base = { spokenName: prev?.spokenName ?? m.name ?? "", rejected: prev?.rejected ?? [] };
  const result = matchMedicine(m.name ?? "", m.strength, { exclude: base.rejected });
  if (opts.keepDecision && prev?.decision === "confirmed" && prev.selected) {
    const c = candidateByKey(prev.selected, m.strength);
    return applyForm({ ...m, catalogId: c?.medicineId ?? null, match: { ...base, selected: prev.selected, decision: "confirmed" } }, c);
  }
  const auto = result.status === "matched" ? result.candidates[0] : null;
  return applyForm({ ...m, catalogId: auto?.medicineId ?? null, match: { ...base, selected: auto?.key ?? null, decision: "pending" } }, auto);
}

/** Doctor confirms the candidate (the automatic exact match, or one chosen from the list). Name takes the candidate's name. */
export function confirmCandidate<T extends DraftMedicine>(m: T, key: string): T {
  const c = candidateByKey(key, m.strength);
  if (!c) return m;
  return applyForm({
    ...m,
    name: c.display,
    catalogId: c.medicineId,
    nameVerified: false,
    match: { spokenName: m.match?.spokenName ?? m.name ?? "", rejected: (m.match?.rejected ?? []).filter((k) => k !== key), selected: key, decision: "confirmed" },
    clarify: m.clarify.filter((x) => x.field !== "name"),
  }, c);
}

/** Doctor rejects the candidate in effect. The line falls back to "unverified as spoken" until corrected or verified. */
export function rejectCandidate<T extends DraftMedicine>(m: T, key: string): T {
  const rejected = [...new Set([...(m.match?.rejected ?? []), key])];
  return applyForm({ ...m, catalogId: null, match: { spokenName: m.match?.spokenName ?? m.name ?? "", rejected, selected: null, decision: "rejected" } }, null);
}
