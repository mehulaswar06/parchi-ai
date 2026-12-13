/**
 * THE shared access-verification helper (parchi-ai-whn). Both the Bolna script tool (lib/calls/bolnaTool.ts) and the
 * WhatsApp patient requests (lib/whatsapp/patientRequest.ts) call verifyAccess, so a channel can never be more lenient
 * than another. Pure + dependency-injected (no DB, no server-only) so scripts/access-check.ts runs it with fakes.
 *
 * Rule: health data is released only when the NUMBER belongs to the code's patient (the patient's own phone, or a
 * caregiver registered with consent) AND the PIN (6-digit access code) is correct, current and not locked out.
 * The one documented relaxation: a channel may set `patientNumberSufficient` (WhatsApp) so the patient's OWN registered
 * number (authenticated by the provider) can ask for their prescription without typing the PIN. Caregivers and every other
 * number always need the PIN, and an unregistered number is NEVER released to, even with a correct PIN.
 *
 * Reuses the inbound lockouts (per code hash / per caller hash per hour, and per session) and access_events.
 * Never stores or returns a phone number or a plaintext PIN; events carry only HMAC hashes.
 */
import { MAX_TRIES, codeStatus, hashCaller, hashesEqual, isLocked, parseCode, type CodeStatus } from "../inbound/flow";

export type Channel = "call" | "whatsapp";
export type VerifyDeny = "bad_pin" | "wrong_code" | "expired" | "revoked" | "locked" | "number_not_registered" | "pin_required" | "no_consent" | "no_prescription";

export const tail10 = (n: string | null | undefined) => (n ?? "").replace(/\D/g, "").slice(-10);
export const sameNumber = (a: string, b: string) => { const x = a.replace(/\D/g, ""), y = b.replace(/\D/g, ""); return x.length >= 8 && y.length >= 8 && x.slice(-10) === y.slice(-10); };

export interface AccessCodeRow { code: string; expiresAt: Date | null; revokedAt: Date | null; revisionId: string; prescriptionId: string | null; patientId?: string | null; current: boolean }
export interface PatientAccess { patientId: string; phone: string; /** communication consent (cleared by STOP) */ consent: boolean; caregivers: { id: string; number: string; consent: boolean }[] }
export interface AccessEventInput { callSid: string; type: string; codeHash?: string | null; callerHash?: string | null; revisionId?: string | null; language?: string | null }

export interface VerifyDeps {
  lookupCode(codeHash: string): Promise<AccessCodeRow | null>;
  recentFailures(codeHash: string | null, callerHash: string | null): Promise<{ code: number; caller: number }>;
  /** Failed attempts already recorded for this session (a Bolna call). Optional: WhatsApp sessions are one message. */
  callFailures?(sessionId: string): Promise<number>;
  recordAccessEvent(e: AccessEventInput): Promise<void>;
  /** Patient phone + caregivers (including those without consent; the helper filters). Null if the patient is unknown. */
  getPatientAccess(patientId: string): Promise<PatientAccess | null>;
  /** Ids of patients whose OWN phone matches the number (never caregivers). */
  findPatientsByNumber(number: string): Promise<string[]>;
  /** The patient's live confirmed prescription + revision, if any. */
  currentPrescriptionForPatient(patientId: string): Promise<{ prescriptionId: string; revisionId: string } | null>;
  hashCode(code: string): string;
  callerSecret: string;
  now?: Date;
}

export interface VerifyRequest {
  channel: Channel;
  /** access_events.call_sid: the Bolna execution id, or the WhatsApp message session id. */
  sessionId: string;
  /** The number the channel authenticated: the number WE dialled (call) or the WhatsApp sender. Never an agent-supplied value. */
  number: string;
  /** Raw PIN as typed or spoken, or null when the sender gave none. */
  pin: string | null;
  /** A code hash proven earlier by a signed grant (WhatsApp buttons); it is re-validated, never trusted blindly. */
  grantedCodeHash?: string | null;
  /** Calls are bound to one prescription: a PIN of any other prescription is "wrong". */
  prescriptionId?: string | null;
  patientNumberSufficient?: boolean;
  requirePatientConsent?: boolean;
  language?: string | null;
}

export type VerifyResult =
  | { ok: true; via: "patient" | "caregiver"; pinVerified: boolean; patientId: string; prescriptionId: string; revisionId: string; codeHash: string | null; callerHash: string; caregiverId: string | null }
  | { ok: false; reason: VerifyDeny; callerHash: string };

export async function verifyAccess(d: VerifyDeps, req: VerifyRequest): Promise<VerifyResult> {
  const now = d.now ?? new Date();
  const callerHash = hashCaller(tail10(req.number) || "unknown", d.callerSecret);
  const ev = (type: string, more: { codeHash?: string; revisionId?: string } = {}) => d.recordAccessEvent({ callSid: req.sessionId, type, callerHash, language: req.language ?? null, ...more });
  const deny = (reason: VerifyDeny): VerifyResult => ({ ok: false, reason, callerHash });

  const hasPin = req.pin !== null && req.pin !== "";
  const granted = req.grantedCodeHash || null;
  const code = hasPin ? parseCode(req.pin) : null;
  const codeHash = granted ?? (hasPin ? d.hashCode(code ?? "invalid") : null);
  const usable = codeHash !== null && (!!code || !!granted);

  const fails = await d.recentFailures(usable ? codeHash : null, callerHash);
  const sessionFails = d.callFailures ? await d.callFailures(req.sessionId) : 0;
  if (isLocked(fails.code, fails.caller) || sessionFails >= MAX_TRIES) {
    await ev(fails.caller >= fails.code ? "caller_locked" : "code_locked", usable ? { codeHash: codeHash! } : {});
    return deny("locked");
  }

  // ---- no PIN: only the patient's own registered number on a channel that allows it ----
  if (!hasPin && !granted) {
    if (!req.patientNumberSufficient) { await ev("code_not_found"); return deny("bad_pin"); } // a channel that always needs a PIN: an empty one is a failed attempt
    const ids = await d.findPatientsByNumber(req.number);
    if (ids.length !== 1) return deny("pin_required"); // unknown or ambiguous number: PIN first, nothing else
    const access = await d.getPatientAccess(ids[0]);
    if (!access || !sameNumber(access.phone, req.number)) return deny("pin_required");
    if (req.requirePatientConsent && !access.consent) { await ev("consent_missing"); return deny("no_consent"); }
    const cur = await d.currentPrescriptionForPatient(access.patientId);
    if (!cur) return deny("no_prescription");
    return { ok: true, via: "patient", pinVerified: false, patientId: access.patientId, prescriptionId: cur.prescriptionId, revisionId: cur.revisionId, codeHash: null, callerHash, caregiverId: null };
  }

  // ---- PIN path ----
  if (!usable) { await ev("code_not_found"); return deny("bad_pin"); }
  const row = await d.lookupCode(codeHash!);
  // constant-time confirmation that the stored key equals the hash we computed; and it must belong to the bound prescription
  const bound = !!row && !!row.prescriptionId && hashesEqual(row.code, codeHash!) && (!req.prescriptionId || row.prescriptionId === req.prescriptionId);
  const status: CodeStatus = codeStatus(bound ? row : null, now);
  if (status === "not_found") { await ev("code_not_found", { codeHash: codeHash! }); return deny("wrong_code"); }
  if (status === "expired" || status === "revoked") { await ev(status === "expired" ? "code_expired" : "code_revoked", { codeHash: codeHash!, revisionId: row!.revisionId }); return deny(status); }
  if (!row!.current) { await ev("code_revoked", { codeHash: codeHash!, revisionId: row!.revisionId }); return deny("revoked"); } // superseded: never released

  // The number must belong to this code's patient. An unregistered number is flagged (visible on the patient's activity feed) and refused.
  const access = row!.patientId ? await d.getPatientAccess(row!.patientId) : null;
  if (!access) { await ev("unknown_sender", { codeHash: codeHash!, revisionId: row!.revisionId }); return deny("number_not_registered"); }
  let via: "patient" | "caregiver" | null = sameNumber(access.phone, req.number) ? "patient" : null;
  let caregiverId: string | null = null;
  if (!via) { const cg = access.caregivers.find((c) => c.consent && sameNumber(c.number, req.number)); if (cg) { via = "caregiver"; caregiverId = cg.id; } }
  if (!via) { await ev("unknown_sender", { codeHash: codeHash!, revisionId: row!.revisionId }); return deny("number_not_registered"); }
  if (req.requirePatientConsent && !access.consent) { await ev("consent_missing", { codeHash: codeHash!, revisionId: row!.revisionId }); return deny("no_consent"); }

  await ev("code_ok", { codeHash: codeHash!, revisionId: row!.revisionId });
  return { ok: true, via, pinVerified: true, patientId: access.patientId, prescriptionId: row!.prescriptionId!, revisionId: row!.revisionId, codeHash: codeHash!, callerHash, caregiverId };
}
