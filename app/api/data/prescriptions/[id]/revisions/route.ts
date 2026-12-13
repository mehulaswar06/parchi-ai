import { badId, json, routeId, withData } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Full approval history for one prescription (oldest first). */
export async function GET(req: Request, { params }: Ctx) {
  return withData(req, async (repos) => {
    const id = await routeId(params);
    if (!id) return badId();
    return json({ revisions: await repos.prescriptions.revisions(id) });
  });
}
