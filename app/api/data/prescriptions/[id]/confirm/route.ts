import { ConfirmRequestSchema } from "@/lib/data/models";
import { badId, body, json, reject, routeId, withData } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Doctor confirmation. Server re-validates the STORED draft, requires the fingerprint the doctor reviewed,
 * records an immutable revision and is idempotent on `idempotencyKey`.
 */
export async function POST(req: Request, { params }: Ctx) {
  return withData(req, async (repos) => {
    const id = await routeId(params);
    if (!id) return badId();
    const b = await body(req, ConfirmRequestSchema);
    if (!b.ok) return b.error;
    const r = await repos.prescriptions.confirm(id, b.data);
    return r.ok ? json({ prescription: r.rx, revision: r.revision, idempotent: r.idempotent, superseded: r.writes.revisions.filter((x) => x.status === "superseded"), schedules: r.writes.schedules, doseEvents: r.writes.doseEvents }) : reject(r);
  });
}
