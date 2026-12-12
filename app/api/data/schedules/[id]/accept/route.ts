import { z } from "zod";
import { body, json, reject, withData } from "@/lib/data/server";
import { ScheduleIdSchema } from "@/lib/schedule/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Body = z.object({
  times: z.record(z.string().regex(/^[a-z0-9_]{1,20}$/), HHMM).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  firstDoseTime: HHMM.optional(),
}).strict();

/** Accept the proposed reminder windows (or adjusted ones). Idempotent; only for the current approved revision. */
export async function POST(req: Request, { params }: Ctx) {
  return withData(req, async (repos) => {
    const { id } = await params;
    if (!ScheduleIdSchema.safeParse(id).success) return json({ error: "Invalid id.", code: "bad_request" }, 400);
    const b = await body(req, Body);
    if (!b.ok) return b.error;
    const r = await repos.schedules.accept(id, b.data);
    return r.ok ? json({ schedule: r.schedule, events: r.events }) : reject(r);
  });
}
