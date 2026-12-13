import { createHash } from "node:crypto";
import type { Language } from "../languages";

/**
 * Pure (no DB, no network, no server-only) cache logic for approved audio clips, so it can be unit-checked with fakes.
 * A clip is pinned to the SHA-256 of the exact script text it was spoken from. A request for a (revision, language)
 * reuses the newest clip whose hash still equals the text hash; otherwise a NEW audioVersion is stored. Existing clips
 * are never overwritten or deleted.
 */
export const scriptHash = (text: string) => createHash("sha256").update(text).digest("hex");

export interface ClipMeta { audioVersion: number; scriptSha256: string }

/** Newest clip pinned to exactly this text, or null. */
export const pickCachedClip = (existing: ClipMeta[], sha: string): ClipMeta | null =>
  [...existing].filter((c) => c.scriptSha256 === sha).sort((a, b) => b.audioVersion - a.audioVersion)[0] ?? null;

export const nextAudioVersion = (existing: ClipMeta[]) => existing.reduce((n, c) => Math.max(n, c.audioVersion), 0) + 1;

/** Thrown by a store when (revision, language, audioVersion) already exists (two requests raced). */
export class DuplicateClipVersion extends Error {}

export interface ClipStore {
  list(revisionId: string, language: Language): Promise<ClipMeta[]>;
  insert(row: { revisionId: string; language: Language; audioVersion: number; scriptSha256: string; data: Buffer }): Promise<void>;
}
export interface EnsuredClip { audioVersion: number; scriptSha256: string; /** true when an existing clip was reused (no synthesis) */ cached: boolean }

/** Cache-or-generate. `synth` is only called on a miss. */
export async function ensureClip(store: ClipStore, synth: (text: string, language: Language) => Promise<Buffer>, input: { revisionId: string; language: Language; text: string }): Promise<EnsuredClip> {
  const sha = scriptHash(input.text);
  const hit = pickCachedClip(await store.list(input.revisionId, input.language), sha);
  if (hit) return { audioVersion: hit.audioVersion, scriptSha256: sha, cached: true };
  const data = await synth(input.text, input.language);
  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await store.list(input.revisionId, input.language);
    const raced = pickCachedClip(existing, sha);
    if (raced) return { audioVersion: raced.audioVersion, scriptSha256: sha, cached: true };
    const audioVersion = nextAudioVersion(existing);
    try {
      await store.insert({ revisionId: input.revisionId, language: input.language, audioVersion, scriptSha256: sha, data });
      return { audioVersion, scriptSha256: sha, cached: false };
    } catch (e) { if (!(e instanceof DuplicateClipVersion)) throw e; }
  }
  throw new Error("Could not allocate an audio version");
}
