// DISABLED (2026-12-13, product decision): ElevenLabs conversational AI integration is commented out, not deleted.
// Nothing here runs or is routed. To restore, remove the leading "// " from each line below and the `export {};`.
// The Twilio PIN IVR, ElevenLabs prompt voices and approved-audio TTS do not depend on this file.
export {};

// import { NextResponse } from "next/server";
// import { z } from "zod";
// import { startAgentCall } from "@/lib/calls/agentCall";
// import { isDbConfigured } from "@/lib/db/client";
// import { guard } from "@/lib/rateLimit";
//
// export const runtime = "nodejs";
// export const dynamic = "force-dynamic";
//
// /**
//  * Starts an end-to-end ElevenLabs call for a confirmed prescription (doctor-authenticated by proxy.ts). Like
//  * /api/calls/start, the body is a reference only: the number comes from the stored patient, must be allow-listed,
//  * and the patient's recorded consent must be true. The agent discloses nothing until the patient's spoken PIN is verified.
//  */
// const Body = z.object({ prescriptionId: z.string().min(1).max(64), consent: z.literal(true) }).strict();
//
// export async function POST(req: Request) {
//   if (!isDbConfigured()) return NextResponse.json({ error: "Calls need the database.", code: "not_configured" }, { status: 503 });
//   const blocked = guard(req, "call");
//   if (blocked) return blocked;
//   const parsed = Body.safeParse(await req.json().catch(() => null));
//   if (!parsed.success) return NextResponse.json({ error: "Invalid request. A prescription reference and the patient's consent are required.", code: "bad_request" }, { status: 400 });
//   try {
//     const r = await startAgentCall(parsed.data.prescriptionId);
//     if (!r.ok) return NextResponse.json({ error: r.message, code: r.code }, { status: r.status });
//     return NextResponse.json({ ok: true, key: r.key }, { headers: { "cache-control": "no-store" } });
//   } catch (e) {
//     console.warn(`[calls] agent start error: ${(e as Error).name}`);
//     return NextResponse.json({ error: "Could not start the call.", code: "server_error" }, { status: 500 });
//   }
// }
