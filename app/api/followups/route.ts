import { shapeFollowUps } from "@/lib/followUps";
import { getDataConfig, getRepositories, json } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Doctor-only (proxy.ts gates /api/*). End-of-course follow-ups with the patient's structured answers per channel. No phone numbers or provider ids. */
export async function GET() {
  if (getDataConfig().mode !== "postgres") return json({ error: "Follow-ups need the cloud data mode.", code: "not_configured" }, 503);
  try {
    const repos = getRepositories();
    const [list, patients] = await Promise.all([repos.followUps.list(), repos.patients.list()]);
    return json({ items: shapeFollowUps(list, new Map(patients.map((p) => [p.id, p.name]))), generatedAt: new Date().toISOString() });
  } catch (e) {
    console.warn(`[followups] list error: ${(e as Error).name}`);
    return json({ error: "Could not load follow-ups.", code: "server_error" }, 500);
  }
}
