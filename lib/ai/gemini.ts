import "server-only";
import { ApiError, GoogleGenAI, ThinkingLevel } from "@google/genai";
import { AI_TIMEOUT_MS, geminiKey, getAiConfig } from "./config";

/** Shared Gemini JSON caller: model fallback chain, schema-compat retry, sanitised errors. */

export type GeminiFail = { status: number; code: string; message: string };

export function mapGeminiError(e: unknown): GeminiFail {
  if (e instanceof ApiError) {
    const msg = e.message.toLowerCase();
    if (e.status === 401 || e.status === 403 || msg.includes("api key not valid") || msg.includes("api_key_invalid"))
      return { status: 502, code: "invalid_key", message: "Gemini rejected the API key or the key lacks permission. Check GEMINI_API_KEY on the server." };
    if (e.status === 402 || (e.status === 429 && msg.includes("credit")) || msg.includes("prepayment"))
      return { status: 502, code: "insufficient_credits", message: "Gemini reports the project has no remaining credits (billing). Top up in Google AI Studio, or use the local parser." };
    if (e.status === 429) return { status: 429, code: "quota", message: "Gemini quota or rate limit reached. Wait and retry, or use the local parser." };
    if (e.status === 404 || (msg.includes("not found") && msg.includes("model")))
      return { status: 502, code: "model_unavailable", message: "The configured Gemini model is not available for this key. Check GEMINI_MODEL." };
    if (e.status === 503) return { status: 503, code: "model_overloaded", message: "Gemini models are overloaded right now (HTTP 503 high demand). Retry in a moment, or use the local parser." };
    if (e.status >= 500) return { status: 502, code: "provider_error", message: `Gemini service error (HTTP ${e.status}). Retry shortly.` };
    return { status: 502, code: "bad_request", message: `Gemini rejected the request (HTTP ${e.status}).` };
  }
  const name = (e as Error)?.name;
  if (name === "AbortError" || name === "TimeoutError") return { status: 504, code: "timeout", message: "Gemini took too long to respond. Retry, or use the local parser." };
  return { status: 502, code: "network", message: "Could not reach Gemini. Check the server's internet connection." };
}

/** Status codes and model only — never the key or transcript. */
function describe(e: unknown, model: string) {
  if (e instanceof ApiError) {
    let status = "-";
    try { status = JSON.parse(e.message)?.error?.status ?? "-"; } catch {}
    return `http=${e.status} status=${status} model=${model}`;
  }
  return `${(e as Error)?.name ?? "error"} model=${model}`;
}

const retryable = (e: unknown) => e instanceof ApiError && [429, 503, 404].includes(e.status);

export type GeminiJsonResult =
  | { ok: true; json: unknown; model: string; configuredModel: string; fallbackUsed: boolean; latencyMs: number; compat: boolean }
  | { ok: false; fail: GeminiFail };

export async function generateJson(opts: { system: string; contents: string; schema: unknown; task: string }): Promise<GeminiJsonResult> {
  const cfg = getAiConfig();
  const ai = new GoogleGenAI({ apiKey: geminiKey() });
  const started = Date.now();
  const call = (model: string, strict: boolean) =>
    ai.models.generateContent({
      model,
      contents: opts.contents,
      config: {
        systemInstruction: opts.system,
        responseMimeType: "application/json",
        ...(strict ? { responseJsonSchema: opts.schema, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        abortSignal: AbortSignal.timeout(AI_TIMEOUT_MS),
      },
    });

  let text: string | undefined;
  let compat = false;
  let usedModel = cfg.model;
  let lastError: unknown = null;
  for (const model of [cfg.model, ...cfg.fallbackModels.filter((m) => m !== cfg.model)]) {
    usedModel = model;
    try {
      try {
        text = (await call(model, true)).text;
      } catch (e) {
        // Some models reject the JSON-schema or thinking options (HTTP 400). Retry once in plain JSON mode;
        // callers always Zod-validate the output, so nothing unvalidated reaches the UI.
        if (e instanceof ApiError && e.status === 400) { compat = true; text = (await call(model, false)).text; }
        else throw e;
      }
      lastError = null;
      break;
    } catch (e) {
      lastError = e;
      console.warn(`[ai] Gemini ${opts.task} call failed: ${describe(e, model)}`);
      if (!retryable(e)) break; // auth / bad request / timeout: do not hop models
    }
  }
  if (lastError) {
    const fail = mapGeminiError(lastError);
    console.warn(`[ai] Gemini ${opts.task} failed: ${fail.code} model=${usedModel}`);
    return { ok: false, fail };
  }
  try {
    return { ok: true, json: JSON.parse(text ?? ""), model: usedModel, configuredModel: cfg.model, fallbackUsed: usedModel !== cfg.model, latencyMs: Date.now() - started, compat };
  } catch {
    return { ok: false, fail: { status: 502, code: "invalid_json", message: "Gemini returned malformed JSON. Nothing was applied." } };
  }
}
