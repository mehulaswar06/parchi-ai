import { getCallConfig } from "@/lib/calls/config";
import { isLang } from "@/lib/calls/flow";
import { decideReminder, reminderAckText, reminderAckTwiml, reminderPromptTwiml, reminderRetryText, reminderStepUrl, reminderText, REMINDER_STAGES, type ReminderStep } from "@/lib/calls/reminder";
import { goodbyeTwiml, silentHangupTwiml, unavailableTwiml, xml } from "@/lib/calls/twiml";
import { verifiedTwilioRequest } from "@/lib/calls/verify";
import { bumpAttempts, getCallContext, logEvent, transition } from "@/lib/db/calls";
import { markNeedsAttention } from "@/lib/data/attention";
import { getApprovedDoseText, getReminderDoseId, markDoseNoResponse, recordDoseResponse } from "@/lib/db/reminders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Key-press webhook for reminder calls (POST, signature-checked). ?step=confirm: only a 1 reveals the reminder; anything else
 * leaves the dose no_response. ?step=answer: 1 taken, 2 not taken, 3 help -> recorded against the call's ONE dose event only.
 * Key presses themselves are never stored; only the resulting event type is.
 */
export async function POST(req: Request) {
  if (process.env.PARCHI_ENABLE_CALLS !== "true") return new Response("Calls are not enabled on this server.", { status: 503 });
  const q = new URL(req.url).searchParams;
  const key = q.get("k") ?? "";
  const step = q.get("step");
  if (step !== "confirm" && step !== "answer") return new Response("Bad request", { status: 400 });
  const { ok, params } = await verifiedTwilioRequest(req);
  if (!ok) return new Response("Bad signature", { status: 401 });

  try {
    const call = await getCallContext(key);
    const doseId = call ? await getReminderDoseId(key) : null;
    if (!call || !doseId || !REMINDER_STAGES[step as ReminderStep].includes(call.stage)) return xml(silentHangupTwiml());
    const base = getCallConfig().baseUrl;
    const lang = isLang(q.get("l")) ? (q.get("l") as "hi" | "mr") : isLang(call.language) ? call.language : "hi";
    const d = decideReminder(step as ReminderStep, params.get("Digits"), call.attempts);

    switch (d.kind) {
      case "no_response":
        if (await transition(key, ["queued", "answered"], "no_response")) { await logEvent(key, "no_response", { reason: d.reason }); await markDoseNoResponse(doseId); }
        return xml(silentHangupTwiml());
      case "remind": {
        if (!(await transition(key, ["queued", "answered"], "confirmed"))) return xml(silentHangupTwiml());
        const med = await getApprovedDoseText(doseId); // null when the dose was superseded / answered meanwhile
        if (!med) { await logEvent(key, "dose_unavailable"); await transition(key, ["confirmed"], "done"); return xml(unavailableTwiml()); }
        await logEvent(key, "reminder_played", { doseEventId: doseId });
        return xml(reminderPromptTwiml(reminderText(lang, med), reminderStepUrl(base, key, "answer", lang)));
      }
      case "reprompt": {
        const med = await getApprovedDoseText(doseId);
        if (!med) return xml(silentHangupTwiml());
        await bumpAttempts(key, call.attempts + 1);
        return xml(reminderPromptTwiml(reminderRetryText(lang, med), reminderStepUrl(base, key, "answer", lang)));
      }
      case "goodbye":
        await transition(key, ["confirmed"], "done");
        await logEvent(key, "goodbye", { reason: d.reason }); // no dose change: the dose stays open (pending)
        return xml(goodbyeTwiml());
      case "report": {
        if (!(await transition(key, ["confirmed"], "done"))) return xml(silentHangupTwiml()); // duplicate webhook
        const written = await recordDoseResponse(key, doseId, d.outcome, { patientId: call.patientId, prescriptionId: call.prescriptionId });
        if (written && d.outcome === "help") await markNeedsAttention(call.prescriptionId);
        if (!written) { await logEvent(key, "dose_unavailable"); return xml(unavailableTwiml()); }
        return xml(reminderAckTwiml(reminderAckText(lang, d.outcome)));
      }
    }
  } catch (e) {
    console.warn(`[calls] remind-gather error: ${(e as Error).name}`);
    return xml(silentHangupTwiml());
  }
}
