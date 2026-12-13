import { json, withData } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Everything the app shell needs, from the canonical store.
 * Seeding the synthetic demo data is OFF by default: a page load must not write data into a database that was cleared.
 * Set PARCHI_AUTO_SEED=1 to seed on first use (demo environments only).
 */
export async function GET(req: Request) {
  return withData(req, async (repos) => {
    if (process.env.PARCHI_AUTO_SEED === "1") await repos.seedIfEmpty();
    return json({ environment: repos.environment, ...(await repos.snapshot()) });
  });
}
