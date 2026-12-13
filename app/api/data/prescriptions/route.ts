import { PrescriptionCreateSchema } from "@/lib/data/models";
import { body, json, reject, withData } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Create a prescription draft. Idempotent on the client-generated id. */
export async function POST(req: Request) {
  return withData(req, async (repos) => {
    const b = await body(req, PrescriptionCreateSchema);
    if (!b.ok) return b.error;
    const r = await repos.prescriptions.createDraft(b.data);
    return r.ok ? json({ prescription: r.rx, created: r.created }, r.created ? 201 : 200) : reject(r);
  });
}
