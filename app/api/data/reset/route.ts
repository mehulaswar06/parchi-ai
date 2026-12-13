import { json, withData } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Restore the synthetic demo environment to its seeded state (affects every authorised session). */
export async function POST(req: Request) {
  return withData(req, async (repos) => {
    await repos.resetDemo();
    return json({ ok: true, ...(await repos.snapshot()) });
  });
}
