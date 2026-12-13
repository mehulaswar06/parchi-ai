import { createHmac, randomInt } from "node:crypto";
import { z } from "zod";
import { DraftSchema, MedicineSchema } from "./schema";
import { buildPatientScript, scriptToSpeech, type ScriptLine } from "./script";
import { toSchemaDraft } from "./parser";
import { DraftMedicineSchema as CanonicalDraftMedicineSchema } from "./data/models";
import { SymptomEntrySchema, withConfirmedSymptomsOnly } from "./consultation";
import { blockers, fingerprint, validateDraft } from "./validate";
import { LANGUAGE_CODES } from "./languages";
import type { DraftState, Language } from "./types";

/** Pure, DB-free helpers for POST /api/prescriptions/confirm (kept testable with tsx). */

export const ACCESS_CODE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const Id = z.string().min(1).max(64);
const RoundThreeMedicineFields = CanonicalDraftMedicineSchema.pick({ dosageForm: true, dosageFormSource: true, route: true, match: true });
const ClarifySchema = z.object({
  field: z.enum(["name", "strength", "dose", "frequency", "timing", "duration_days"]),
  literal: z.string().max(500),
  reason: z.string().max(500),
});
const DraftMedicineSchema = MedicineSchema.extend({
  id: Id,
  catalogId: z.string().max(64).nullable(),
  nameVerified: z.boolean(),
  spoken: z.string().max(1000),
  clarify: z.array(ClarifySchema).max(20),
  notes: z.array(z.string().max(1000)).max(50),
  // Round 3 review state (catalogue match decision, dosage form + provenance, dictated route). Without these, zod
  // strips them and the server re-validation sees an unconfirmed match / unresolved form and refuses every confirmation.
  ...RoundThreeMedicineFields.shape,
});
const DraftStateSchema = DraftSchema.extend({ medicines: z.array(DraftMedicineSchema).max(30), symptoms: z.array(SymptomEntrySchema).max(20).optional() });

export const ConfirmBodySchema = z.object({
  prescription: z.object({
    id: Id,
    source: z.enum(["sample", "microphone", "elevenlabs", "typed"]),
    parser: z.enum(["deterministic", "ai"]),
    transcriptRaw: z.string().max(20000),
    transcriptEdited: z.string().max(20000),
    unplaced: z.array(z.string().max(2000)).max(100),
    parserNotes: z.array(z.string().max(2000)).max(100),
    acknowledged: z.array(z.string().max(200)).max(200),
    draft: DraftStateSchema,
  }),
  patient: z.object({
    id: Id,
    name: z.string().trim().min(1).max(200),
    age: z.number().int().min(0).max(130).nullable(),
    sex: z.enum(["F", "M", "Other"]),
    language: z.enum(LANGUAGE_CODES),
    phone: z.string().max(40),
    consent: z.boolean(),
  }),
});
export type ConfirmBody = z.infer<typeof ConfirmBodySchema>;

export interface RevisionSnapshot {
  draft: DraftState;
  patient: { id: string; name: string; language: Language };
  /** Patient-language scripts built from the approved draft only. `lines` for display, `speech` for TTS. */
  scripts: Record<Language, { lines: ScriptLine[]; speech: string }>;
}

export type Prepared =
  | { ok: true; draft: DraftState; fingerprint: string; snapshot: RevisionSnapshot }
  | { ok: false; error: string; issues?: string[] };

/** Validate (zod + the same blocker rules as the review screen), recompute fingerprint, build both scripts. */
export function prepareConfirmation(raw: unknown): Prepared & { body?: ConfirmBody } {
  const parsed = ConfirmBodySchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid confirmation payload.", issues: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`) };
  const body = parsed.data;
  const draft = body.prescription.draft as DraftState;

  if (!DraftSchema.safeParse(toSchemaDraft(draft)).success) return { ok: false, error: "Draft does not match the prescription schema." };
  const block = blockers(validateDraft({ draft, unplaced: body.prescription.unplaced, acknowledged: body.prescription.acknowledged, parser: body.prescription.parser }));
  if (block.length) return { ok: false, error: "Draft has unresolved blockers.", issues: block.slice(0, 10).map((b) => b.message) };

  const scripts = {} as RevisionSnapshot["scripts"];
  for (const lang of LANGUAGE_CODES) {
    const lines = buildPatientScript(draft, body.patient, lang, { spoken: true });
    scripts[lang] = { lines, speech: scriptToSpeech(lines) };
  }
  return {
    ok: true, body, draft, fingerprint: fingerprint(draft),
    snapshot: { draft: withConfirmedSymptomsOnly(draft), patient: { id: body.patient.id, name: body.patient.name, language: body.patient.language }, scripts },
  };
}

export const generateAccessCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

/** HMAC key: dedicated secret, else derived from the doctor passcode (distinct domain from session cookies). */
export function accessCodeSecret(env: Record<string, string | undefined> = process.env): string | null {
  if (env.PARCHI_SESSION_SECRET) return `parchi-access-code:${env.PARCHI_SESSION_SECRET}`;
  if (env.PARCHI_DOCTOR_PASSCODE) return `parchi-access-code:passcode:${env.PARCHI_DOCTOR_PASSCODE}`;
  return null;
}

export const hashAccessCode = (code: string, secret: string) => createHmac("sha256", secret).update(code).digest("hex");
