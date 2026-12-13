import { getCallConfig } from "@/lib/calls/config";
import { isLang, isMachine } from "@/lib/calls/flow";
import { reminderStepUrl } from "@/lib/calls/reminder";
import { greetingTwiml, silentHangupTwiml, xml } from "@/lib/calls/twiml";
import { verifiedTwilioRequest } from "@/lib/calls/verify";
import { getCallContext, logEvent, transition } from "@/lib/db/calls";
import { getReminderDoseId, markDoseNoResponse } from "@/lib/db/reminders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Voice webhook for reminder calls (signature-checked). Returns ONLY the neutral press-1 greeting; the dose is not mentioned until a 1. */
async function handle(req: Request) {
  if (process.env.PARCHI_ENABLE_CALLS !== "true") return new Response("Calls are not enabled on this server.", { status: 503 });
  const key = new URL(req.url).searchParams.get("k") ?? "";
  const { ok, params } = await verifiedTwilioRequest(req);
  if (!ok) return new Response("Bad signature", { status: 401 });
  try {
    const call = await getCallContext(key);
    const doseId = call ? await getReminderDoseId(key) : null;
    if (!call || !doseId) return xml(silentHangupTwiml());
    if (isMachine(params.get("AnsweredBy"))) {
      if (await transition(key, ["queued", "answered"], "no_response")) { await logEvent(key, "no_response", { reason: "machine" }); await markDoseNoResponse(doseId); }
      return xml(silentHangupTwiml());
    }
    if (await transition(key, ["queued"], "answered")) await logEvent(key, "answered"); // answered alone changes no dose
    const lang = isLang(call.language) ? call.language : "hi";
    return xml(greetingTwiml(reminderStepUrl(getCallConfig().baseUrl, key, "confirm", lang)));
  } catch (e) {
    console.warn(`[calls] remind-twiml error: ${(e as Error).name}`);
    return xml(silentHangupTwiml());
  }
}
export const GET = handle;
export const POST = handle;
