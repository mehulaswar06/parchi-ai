import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { createBolnaReminderSender } from "@/lib/calls/bolnaReminderSender";
import { createBolnaFollowUpSender } from "@/lib/calls/bolnaFollowUpSender";
import { sweepFollowUpAssistance } from "@/lib/db/followUps";
import { createWhatsAppFollowUpSender } from "@/lib/whatsapp/followUpSender";
import { createWhatsAppReminderSender } from "@/lib/whatsapp/reminder";
import { getDataConfig, getRepositories, json } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ channel: z.enum(["unassigned", "whatsapp", "voice", "sms"]).optional() }).strict();

/**
 * Provider-neutral due-event processor, for a future authenticated scheduled job (e.g. Cloud Scheduler -> this URL).
 * Auth: `Authorization: Bearer <PARCHI_WORKER_TOKEN>` (server secret, >= 32 chars). Not reachable with a browser session.
 * It prepares reminder payloads (one attempt per due dose event) and, for channel "whatsapp" (Meta) or "voice" (Bolna call), sends each prepared
 * attempt once (claim-before-send, so a retried/concurrent run cannot duplicate a send) and records the provider
 * result; delivery/read status arrives later via the WhatsApp webhook. It never marks a dose taken.
 */
export async function POST(req: Request) {
  const token = process.env.PARCHI_WORKER_TOKEN ?? "";
  if (getDataConfig().mode !== "postgres") return json({ error: "Cloud data mode is not enabled.", code: "local_mode" }, 404);
  if (token.length < 32) return json({ error: "Worker endpoint is not configured.", code: "not_configured" }, 503);
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const h = (s: string) => createHash("sha256").update(s).digest();
  if (!given || !timingSafeEqual(h(given), h(token))) return json({ error: "Unauthorized.", code: "unauthorized" }, 401);
  // Body is optional (a scheduler may POST nothing); when present it must be valid JSON matching the schema.
  const raw = await req.text().catch(() => "");
  let input: unknown = {};
  if (raw.trim()) { try { input = JSON.parse(raw); } catch { input = null; } }
  const b = Body.safeParse(input);
  if (!b.success) return json({ error: "Invalid request body.", code: "bad_request" }, 400);
  try {
    const r = await getRepositories().dispatch.processDue({ channel: b.data.channel });
    const sent = b.data.channel === "whatsapp" ? await getRepositories().dispatch.sendPrepared(createWhatsAppReminderSender())
      : b.data.channel === "voice" ? await getRepositories().dispatch.sendPrepared(createBolnaReminderSender()) : null;
    // End-of-course follow-up (parchi-ai-aad): prepare once per ended course, send the same channel, and heal missing doctor alerts.
    const repos = getRepositories();
    const fu = await repos.followUps.prepareDue();
    const followUpSent = b.data.channel === "whatsapp" ? await repos.followUps.sendPrepared(createWhatsAppFollowUpSender())
      : b.data.channel === "voice" ? await repos.followUps.sendPrepared(createBolnaFollowUpSender()) : null;
    const followUpAlerts = await sweepFollowUpAssistance(repos).catch(() => -1);
    return json({ now: r.now, checked: r.checked, prepared: r.prepared.length, payloads: r.prepared, skipped: r.skipped, completedSchedules: r.completedSchedules, sent, followUps: { ...fu, sent: followUpSent, alertsRaised: followUpAlerts } });
  } catch (e) {
    console.error(`[parchi:worker] dispatch-due failed: ${(e as Error).message?.slice(0, 160)}`);
    return json({ error: "Storage unavailable.", code: "storage_unavailable" }, 503);
  }
}
