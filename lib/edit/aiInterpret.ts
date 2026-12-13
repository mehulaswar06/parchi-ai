import { correctionContext } from "../ai/correctionAi";
import type { DraftState } from "../types";
import { resolveAiOperations } from "./aiOperations";
import type { UtteranceEdit } from "./utterance";

/**
 * AI first, deterministic parser as the fallback (parchi-ai-cqg). The caller runs the offline parser when this returns
 * { ok:false } and shows `notice` so the doctor always knows which interpreter produced what they are looking at.
 */
export type AiCall = (said: string, context: ReturnType<typeof correctionContext>) => Promise<{ ok: true; operations: unknown; model: string } | { ok: false; error: string }>;
export type AiInterpretation = { ok: true; edits: UtteranceEdit[]; model: string } | { ok: false; notice: string };

export const OFFLINE_DISABLED_NOTICE = "AI is not enabled on this server, so this was interpreted offline by the built-in parser. Check it carefully.";
export const offlineFallbackNotice = (why: string) => `AI unavailable (${why}). Interpreted offline by the built-in parser instead — check carefully.`;

export async function interpretWithAi(opts: { said: string; draft: DraftState; aiEnabled: boolean; call: AiCall; newId?: () => string }): Promise<AiInterpretation> {
  if (!opts.aiEnabled) return { ok: false, notice: OFFLINE_DISABLED_NOTICE };
  let res: Awaited<ReturnType<AiCall>>;
  try { res = await opts.call(opts.said, correctionContext(opts.draft)); } catch { return { ok: false, notice: offlineFallbackNotice("could not reach the server") }; }
  if (!res.ok) return { ok: false, notice: offlineFallbackNotice(res.error) };
  if (!Array.isArray(res.operations)) return { ok: false, notice: offlineFallbackNotice("the answer was not in the edit format") };
  return { ok: true, edits: resolveAiOperations(res.operations, opts.draft, opts.said, res.model, { newId: opts.newId }), model: res.model };
}

/** Browser caller for POST /api/correct. */
export const fetchAiOperations: AiCall = async (said, context) => {
  const res = await fetch("/api/correct", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ correction: said, draft: context }) });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j) return { ok: false, error: j?.error ?? `HTTP ${res.status}` };
  return { ok: true, operations: j.operations, model: j.model ?? "gemini" };
};
