import { json, withData } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Everything the app shell needs, from the canonical store. Seeds the synthetic environment on first use. */
export async function GET(req: Request) {
  return withData(req, async (repos) => {
    await repos.seedIfEmpty();
    return json({ environment: repos.environment, ...(await repos.snapshot()) });
  });
}
