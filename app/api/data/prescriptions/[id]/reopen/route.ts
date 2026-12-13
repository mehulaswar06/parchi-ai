import { badId, json, reject, routeId, withData } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Reopen for editing: the approved snapshot is preserved (status superseded) and reconfirmation is required. */
export async function POST(req: Request, { params }: Ctx) {
  return withData(req, async (repos) => {
    const id = await routeId(params);
    if (!id) return badId();
    const r = await repos.prescriptions.reopen(id);
    return r.ok ? json({ prescription: r.rx, superseded: r.writes.revisions, schedules: r.writes.schedules, doseEvents: r.writes.doseEvents }) : reject(r);
  });
}
