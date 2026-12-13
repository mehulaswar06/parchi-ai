import { badId, json, reject, routeId, withData } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Create pending reminder schedules for the current approved revision (idempotent). */
export async function POST(req: Request, { params }: Ctx) {
  return withData(req, async (repos) => {
    const id = await routeId(params);
    if (!id) return badId();
    const r = await repos.schedules.propose(id);
    return r.ok ? json({ schedules: r.schedules }) : reject(r);
  });
}
