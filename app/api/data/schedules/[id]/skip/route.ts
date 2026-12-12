import { json, reject, withData } from "@/lib/data/server";
import { ScheduleIdSchema } from "@/lib/schedule/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Skip reminders for one medicine: schedule cancelled, future events cancelled. */
export async function POST(req: Request, { params }: Ctx) {
  return withData(req, async (repos) => {
    const { id } = await params;
    if (!ScheduleIdSchema.safeParse(id).success) return json({ error: "Invalid id.", code: "bad_request" }, 400);
    const r = await repos.schedules.skip(id);
    return r.ok ? json({ schedule: r.schedule, events: r.events }) : reject(r);
  });
}
