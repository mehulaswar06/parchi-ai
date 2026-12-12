import type { Patient, Prescription } from "./types";

export interface IssuedCode { rxId: string; code: string; version: number; expiresAt: string }
export type ConfirmOutcome =
  | { kind: "saved"; issued: IssuedCode; fingerprint: string }
  | { kind: "local-only"; reason: string } // server store unavailable (keyless demo): local confirmation still works
  | { kind: "rejected"; message: string; issues: string[] };

/** Calls POST /api/prescriptions/confirm. The returned code is held in memory only (never persisted to localStorage). */
export async function confirmOnServer(rx: Prescription, patient: Patient): Promise<ConfirmOutcome> {
  let res: Response;
  try {
    res = await fetch("/api/prescriptions/confirm", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        prescription: {
          id: rx.id, source: rx.source, parser: rx.parser, transcriptRaw: rx.transcriptRaw, transcriptEdited: rx.transcriptEdited,
          unplaced: rx.unplaced, parserNotes: rx.parserNotes, acknowledged: rx.acknowledged, draft: rx.draft,
        },
        patient: { id: patient.id, name: patient.name, age: patient.age, sex: patient.sex, language: patient.language, phone: patient.phone, consent: patient.consent },
      }),
    });
  } catch {
    return { kind: "local-only", reason: "Server unreachable." };
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return { kind: "saved", fingerprint: data.fingerprint, issued: { rxId: rx.id, code: data.accessCode, version: data.version, expiresAt: data.accessCodeExpiresAt } };
  if (res.status === 503) return { kind: "local-only", reason: data.error ?? "Server store unavailable." };
  return { kind: "rejected", message: data.error ?? `Confirmation failed (${res.status}).`, issues: data.issues ?? [] };
}

/**
 * Tell the server store a confirmed prescription is being edited: it goes back to draft there too, so its access code,
 * audio and reminders stop serving the old revision until renewed confirmation. Best effort (keyless demo: no server).
 */
export function reopenOnServer(rxId: string): void {
  void fetch(`/api/prescriptions/${encodeURIComponent(rxId)}/reopen`, { method: "POST" }).catch(() => undefined);
}
