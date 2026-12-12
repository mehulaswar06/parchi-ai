import { AudioRefSchema } from "@/lib/data/models";
import { badId, body, json, reject, routeId, withData } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Associate generated patient audio (metadata only; audio stays on the device) with the approved revision. */
export async function POST(req: Request, { params }: Ctx) {
  return withData(req, async (repos) => {
    const id = await routeId(params);
    if (!id) return badId();
    const b = await body(req, AudioRefSchema);
    if (!b.ok) return b.error;
    const r = await repos.prescriptions.attachPatientAudio(id, b.data);
    return r.ok ? json({ revision: r.revision }) : reject(r);
  });
}
