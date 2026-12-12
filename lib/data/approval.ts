import type { DoseEvent, PrescriptionRevision } from "./models";
import { buildRevision } from "./models";
import type { DraftState, Prescription } from "../types";
import { DEMO_DOCTOR } from "../types";
import { blockers, fingerprint, validateDraft, type Issue } from "../validate";

/**
 * Pure approval workflow — the single source of truth for confirmation, revisions and supersession.
 * Used identically by the browser-local store, the in-memory repository and the Firestore repository.
 * Every function takes the current state and returns the exact records to write; nothing here performs I/O.
 */

export type Rejection = { ok: false; status: 404 | 409 | 422; code: string; message: string; issues?: Issue[] };

export interface ConfirmPlan {
  ok: true;
  /** true when this request repeats an already-applied confirmation (same idempotency key or same confirmed content). */
  idempotent: boolean;
  rx: Prescription;
  revision: PrescriptionRevision;
  /** Records to write (empty when idempotent). */
  writes: { rx?: Prescription; revisions: PrescriptionRevision[]; doseEvents: DoseEvent[] };
}

export interface ChangePlan {
  ok: true;
  rx: Prescription;
  writes: { rx: Prescription; revisions: PrescriptionRevision[]; doseEvents: DoseEvent[] };
}

export const notFound = (what = "Prescription"): Rejection => ({ ok: false, status: 404, code: "not_found", message: `${what} not found.` });

export const activeRevision = (revisions: PrescriptionRevision[]) => revisions.find((r) => r.status === "confirmed") ?? null;
export const latestRevisionNumber = (revisions: PrescriptionRevision[]) => revisions.reduce((n, r) => Math.max(n, r.revision), 0);

/** Supersede the active revision and invalidate any future outputs (dose events) that were derived from it. */
function supersede(revisions: PrescriptionRevision[], doseEvents: DoseEvent[], now: string, reason: NonNullable<PrescriptionRevision["supersededReason"]>) {
  const active = activeRevision(revisions);
  if (!active) return { revisions: [] as PrescriptionRevision[], doseEvents: [] as DoseEvent[] };
  const rev: PrescriptionRevision = { ...active, status: "superseded", supersededAt: now, supersededReason: reason, updatedAt: now };
  const events = doseEvents
    .filter((e) => e.prescriptionRevision === active.revision && e.status === "scheduled")
    .map((e) => ({ ...e, status: "superseded" as const, updatedAt: now }));
  return { revisions: [rev], doseEvents: events };
}

export function planConfirm(
  rx: Prescription | null,
  revisions: PrescriptionRevision[],
  doseEvents: DoseEvent[],
  req: { expectedFingerprint: string; idempotencyKey: string },
  now: string,
): ConfirmPlan | Rejection {
  if (!rx) return notFound();

  // 1. Replayed request (double click, network retry): return the revision it already produced.
  const replay = revisions.find((r) => r.idempotencyKey === req.idempotencyKey);
  if (replay) return { ok: true, idempotent: true, rx, revision: replay, writes: { revisions: [], doseEvents: [] } };

  // 2. The doctor must have reviewed exactly what is stored.
  const fp = fingerprint(rx.draft);
  if (req.expectedFingerprint !== fp)
    return { ok: false, status: 409, code: "stale_content", message: "The prescription changed since you reviewed it. Review the latest version and confirm again." };

  // 3. Already confirmed with identical content: idempotent, no new revision.
  const active = activeRevision(revisions);
  if (rx.status === "confirmed" && rx.confirmation?.fingerprint === fp && active && active.fingerprint === fp)
    return { ok: true, idempotent: true, rx, revision: active, writes: { revisions: [], doseEvents: [] } };

  // 4. Validate and require every blocker to be resolved.
  const issues = blockers(validateDraft(rx));
  if (issues.length)
    return { ok: false, status: 422, code: "validation_failed", message: `${issues.length} required item(s) must be resolved before confirmation.`, issues };

  // 5. Record a new immutable revision; supersede any previously active one.
  const n = latestRevisionNumber(revisions) + 1;
  const old = supersede(revisions, doseEvents, now, "edited_after_confirmation");
  const revision = buildRevision(rx, { revision: n, fingerprint: fp, confirmedAt: now, doctorName: DEMO_DOCTOR.name, doctorLabel: DEMO_DOCTOR.label, idempotencyKey: req.idempotencyKey });
  const next: Prescription = {
    ...rx,
    status: "confirmed",
    revision: n,
    reconfirmRequired: false,
    changes: rx.changes.map((c) => ({ ...c, seen: true })),
    confirmation: { doctorName: DEMO_DOCTOR.name, doctorLabel: DEMO_DOCTOR.label, at: now, fingerprint: fp, revision: n },
    updatedAt: now,
  };
  return { ok: true, idempotent: false, rx: next, revision, writes: { rx: next, revisions: [...old.revisions, revision], doseEvents: old.doseEvents } };
}

/** Explicitly reopen a confirmed prescription for editing. The approved snapshot is kept, marked superseded. */
export function planReopen(rx: Prescription | null, revisions: PrescriptionRevision[], doseEvents: DoseEvent[], now: string): ChangePlan | Rejection {
  if (!rx) return notFound();
  const old = supersede(revisions, doseEvents, now, "reopened_for_edit");
  const next: Prescription = { ...rx, status: "draft", confirmation: null, reconfirmRequired: rx.reconfirmRequired || rx.status === "confirmed" || old.revisions.length > 0, updatedAt: now };
  return { ok: true, rx: next, writes: { rx: next, ...old } };
}

/**
 * Save working-draft fields. Any draft content edit drops confirmation (mirrors the existing editor):
 * if the prescription was confirmed, its active revision is superseded and renewed confirmation is required.
 */
export function planDraftPatch(
  rx: Prescription | null,
  revisions: PrescriptionRevision[],
  doseEvents: DoseEvent[],
  patch: { draft?: DraftState; acknowledged?: string[]; changes?: Prescription["changes"] },
  now: string,
): ChangePlan | Rejection {
  if (!rx) return notFound();
  if (!patch.draft) {
    const next: Prescription = { ...rx, ...(patch.acknowledged && { acknowledged: patch.acknowledged }), ...(patch.changes && { changes: patch.changes }), updatedAt: now };
    return { ok: true, rx: next, writes: { rx: next, revisions: [], doseEvents: [] } };
  }
  const old = supersede(revisions, doseEvents, now, "edited_after_confirmation");
  const newChanges = (patch.changes?.length ?? rx.changes.length) > rx.changes.length;
  const next: Prescription = {
    ...rx,
    draft: patch.draft,
    ...(patch.acknowledged && { acknowledged: patch.acknowledged }),
    ...(patch.changes && { changes: patch.changes }),
    status: "draft",
    confirmation: null,
    reconfirmRequired: !!rx.reconfirmRequired || rx.status === "confirmed" || old.revisions.length > 0 || newChanges,
    updatedAt: now,
  };
  return { ok: true, rx: next, writes: { rx: next, ...old } };
}

/** Associate generated patient audio with the exact approved revision it was voiced from. */
export function planAudioRef(
  rx: Prescription | null,
  revisions: PrescriptionRevision[],
  input: { revision: number; fingerprint: string; language: "hi" | "mr"; model: string; voiceId: string; chars: number },
  now: string,
): { ok: true; revision: PrescriptionRevision } | Rejection {
  if (!rx) return notFound();
  const active = activeRevision(revisions);
  if (!active || active.revision !== input.revision || active.fingerprint !== input.fingerprint || rx.confirmation?.fingerprint !== input.fingerprint)
    return { ok: false, status: 409, code: "revision_not_active", message: "Audio can only be attached to the currently approved revision." };
  const revision: PrescriptionRevision = {
    ...active,
    patientAudio: { ...active.patientAudio, [input.language]: { language: input.language, provider: "elevenlabs", model: input.model, voiceId: input.voiceId, chars: input.chars, createdAt: now, storage: "device-only" } },
    updatedAt: now,
  };
  return { ok: true, revision };
}

/** Upgrade a pre-Round-3 confirmed record (no revision yet) by recording its approval as revision 1. */
export function backfillRevision(rx: Prescription): { rx: Prescription; revision: PrescriptionRevision } | null {
  if (rx.status !== "confirmed" || !rx.confirmation || rx.revision) return null;
  if (rx.confirmation.fingerprint !== fingerprint(rx.draft)) return null;
  const revision = buildRevision(rx, { revision: 1, fingerprint: rx.confirmation.fingerprint, confirmedAt: rx.confirmation.at, doctorName: rx.confirmation.doctorName, doctorLabel: rx.confirmation.doctorLabel, idempotencyKey: null });
  return { rx: { ...rx, revision: 1, confirmation: { ...rx.confirmation, revision: 1 } }, revision };
}
