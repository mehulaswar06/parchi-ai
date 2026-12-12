import { FollowUpSchema } from "@/lib/data/models";
import { badId, body, json, reject, routeId, withData } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  return withData(req, async (repos) => {
    const id = await routeId(params);
    if (!id) return badId();
    const b = await body(req, FollowUpSchema);
    if (!b.ok) return b.error;
    const r = await repos.prescriptions.setFollowUp(id, b.data.status);
    return r.ok ? json({ prescription: r.rx }) : reject(r);
  });
}
