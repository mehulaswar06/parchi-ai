import { PatientInputSchema } from "@/lib/data/models";
import { badId, body, json, routeId, withData } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: Request, { params }: Ctx) {
  return withData(req, async (repos) => {
    const id = await routeId(params);
    if (!id) return badId();
    const b = await body(req, PatientInputSchema);
    if (!b.ok) return b.error;
    if (b.data.id !== id) return badId();
    return json({ patient: await repos.patients.upsert(b.data) });
  });
}
