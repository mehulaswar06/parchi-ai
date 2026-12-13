import { DraftPatchSchema } from "@/lib/data/models";
import { invalidateLegacyApproval } from "@/lib/db/reopen";
import { badId, body, json, reject, routeId, withData } from "@/lib/data/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Save working-draft fields. A content edit on a confirmed prescription supersedes its approved revision. */
export async function PATCH(req: Request, { params }: Ctx) {
  return withData(req, async (repos) => {
    const id = await routeId(params);
    if (!id) return badId();
    const b = await body(req, DraftPatchSchema);
    if (!b.ok) return b.error;
    // Fail closed: withdraw the legacy server approval (access codes / audio / calls) BEFORE the draft is reopened.
    if ((await repos.prescriptions.get(id))?.status === "confirmed" && !!b.data.draft) await invalidateLegacyApproval(id);
    const r = await repos.prescriptions.patchDraft(id, b.data);
    return r.ok ? json({ prescription: r.rx, superseded: r.writes.revisions, schedules: r.writes.schedules, doseEvents: r.writes.doseEvents }) : reject(r);
  });
}

/** Discard (soft delete). Approved revisions are kept for the audit trail. */
export async function DELETE(req: Request, { params }: Ctx) {
  return withData(req, async (repos) => {
    const id = await routeId(params);
    if (!id) return badId();
    const r = await repos.prescriptions.discard(id);
    return r.ok ? json({ ok: true }) : reject(r);
  });
}
