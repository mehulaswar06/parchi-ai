/**
 * Meta WhatsApp webhook request handling (framework-independent so it can be tested directly).
 * Order for POST: config check -> size limit -> signature over RAW bytes -> JSON -> schema -> durable idempotent
 * processing -> 200. Any storage failure returns 503 so Meta retries (safe: processing is idempotent).
 */
import type { ParchiRepositories } from "../data/repository";
import { EnvelopeSchema, extractEvents, type InboundMessage } from "./envelope";
import { processInboundMessage, processStatus, type ProcessOutcome } from "./process";
import { MAX_WEBHOOK_BODY_BYTES, safeTokenEquals, verifyMetaSignature } from "./security";

export interface HandlerResult { status: number; body: string; contentType: "text/plain" | "application/json" }
const jsonRes = (status: number, b: unknown): HandlerResult => ({ status, body: JSON.stringify(b), contentType: "application/json" });

/** GET: Meta verification handshake. Echoes hub.challenge only for mode=subscribe + matching token. */
export function handleVerify(params: URLSearchParams, verifyToken: string | null): HandlerResult {
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  if (!verifyToken || mode !== "subscribe" || !token || challenge === null || challenge.length > 512 || !safeTokenEquals(token, verifyToken))
    return { status: 403, body: "Forbidden", contentType: "text/plain" };
  return { status: 200, body: challenge, contentType: "text/plain" };
}

export interface PostDeps {
  appSecret: string | null;
  refSecret: string | null;
  repos: ParchiRepositories | null;
  now?: () => string;
  timeoutMs?: number;
  /**
   * Optional conversational layer (the route injects the WhatsApp assistant). Typed messages and voice notes go to
   * `converse` instead of plain recording; `afterButton` acknowledges reminder taps. `defer` runs work after the 200
   * response (Next.js `after`); without it the work runs inline. Without these the handler only records, as before.
   */
  converse?: (msg: Extract<InboundMessage, { kind: "text" | "audio" }>) => Promise<unknown>;
  afterButton?: (msg: Extract<InboundMessage, { kind: "button" }>, outcome: ProcessOutcome) => Promise<unknown>;
  defer?: (task: () => Promise<unknown>) => void;
}

export async function handleNotification(raw: Uint8Array, signature: string | null, deps: PostDeps): Promise<HandlerResult> {
  if (!deps.appSecret || !deps.refSecret || !deps.repos) return jsonRes(503, { error: "Webhook is not configured.", code: "not_configured" }); // fail closed
  if (raw.byteLength > MAX_WEBHOOK_BODY_BYTES) return jsonRes(413, { error: "Payload too large." });
  if (!verifyMetaSignature(raw, signature, deps.appSecret)) return jsonRes(401, { error: "Invalid signature." });

  let json: unknown;
  try { json = JSON.parse(Buffer.from(raw).toString("utf8")); } catch { return jsonRes(400, { error: "Malformed JSON." }); }
  if (json && typeof json === "object" && (json as { object?: unknown }).object !== "whatsapp_business_account")
    return jsonRes(200, { ok: true, ignored: "unsupported_object" }); // signed but not a WABA event: acknowledge, do nothing
  const parsed = EnvelopeSchema.safeParse(json);
  if (!parsed.success) return jsonRes(400, { error: "Unexpected payload structure." });

  const { messages, statuses, ignoredChanges } = extractEvents(parsed.data);
  const now = (deps.now ?? (() => new Date().toISOString()))();
  const ctx = { secret: deps.refSecret, now };
  const later: (() => Promise<unknown>)[] = [];
  const work = (async () => {
    const out: ProcessOutcome[] = [];
    for (const m of messages) {
      if (deps.converse && (m.kind === "text" || m.kind === "audio")) { later.push(() => deps.converse!(m)); continue; }
      const r = await processInboundMessage(deps.repos!, m, ctx);
      out.push(r);
      if (deps.afterButton && m.kind === "button") later.push(() => deps.afterButton!(m, r));
    }
    for (const s of statuses) out.push(await processStatus(deps.repos!, s, ctx));
    return out;
  })();
  try {
    const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("processing timeout")), deps.timeoutMs ?? 8000));
    const results = await Promise.race([work, timeout]);
    // Conversation and acknowledgements: after the 200 when a deferral is available, else inline. Failures are logged only.
    const runLater = async () => { for (const t of later) await t().catch((e) => console.error(`[parchi:whatsapp] assistant failed: ${(e as Error).message?.slice(0, 120)}`)); };
    if (later.length) { if (deps.defer) deps.defer(runLater); else await runLater(); }
    const tally: Record<string, number> = later.length ? { deferred: later.length } : {};
    for (const r of results) tally[r.duplicate ? "duplicate" : r.processingStatus] = (tally[r.duplicate ? "duplicate" : r.processingStatus] ?? 0) + 1;
    return jsonRes(200, { ok: true, messages: messages.length, statuses: statuses.length, ignoredChanges, results: tally });
  } catch (e) {
    // Not acknowledged: Meta retries; already-recorded notifications are idempotent no-ops.
    console.error(`[parchi:whatsapp] processing failed: ${(e as Error).message?.slice(0, 120)}`);
    return jsonRes(503, { error: "Temporarily unable to record the event." });
  }
}
