import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { assistanceRequests, patients } from "@/lib/db/schema";

export const runtime = "nodejs";
const Body = z.object({ patientId: z.string().min(1).max(64), requestId: z.string().min(1).max(64) }).strict();
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  const [patient] = await getDb().select({ id: patients.id }).from(patients).where(eq(patients.id, parsed.data.patientId)).limit(1);
  if (!patient) return Response.json({ error: "Unknown patient" }, { status: 404 });
  const rows = await getDb().update(assistanceRequests).set({ status: "resolved", resolvedAt: new Date() }).where(and(
    eq(assistanceRequests.id, parsed.data.requestId), eq(assistanceRequests.patientId, patient.id), eq(assistanceRequests.status, "open"),
  )).returning({ id: assistanceRequests.id });
  return Response.json({ resolved: rows.length > 0 });
}
