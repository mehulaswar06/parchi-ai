import { getCallConfig } from "@/lib/calls/config";
import { decide, isLang, STAGES_FOR_STEP, type CallStep } from "@/lib/calls/flow";
import { approvedAudioUrl } from "@/lib/calls/playback";
import { registerApprovedCall } from "@/lib/calls/conversation";
import { assistanceTwiml, audioMenuTwiml, goodbyeTwiml, menuRetryTwiml, silentHangupTwiml, stepUrl, unavailableTwiml, xml } from "@/lib/calls/twiml";
import { verifiedTwilioRequest } from "@/lib/calls/verify";
import { bumpAttempts, createAssistance, getCallContext, getStartContext, logEvent, recordPlaybackCompleted, transition } from "@/lib/db/calls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Key-press webhook (POST, signature-checked). ?step=confirm: only a 1 reveals the approved audio; anything else (or silence)
 * logs no_response and plays nothing. ?step=menu: 1 replay, 2 assistance request, 3 switch language. Fails closed (silent hangup).
 * Key presses are never logged or stored.
 */
export async function POST(req: Request) {
  if (process.env.PARCHI_ENABLE_CALLS !== "true") return new Response("Calls are not enabled on this server.", { status: 503 });
  const q = new URL(req.url).searchParams;
  const key = q.get("k") ?? "";
  const step = q.get("step");
  if (step !== "confirm" && step !== "menu") return new Response("Bad request", { status: 400 });
  const { ok, params } = await verifiedTwilioRequest(req);
  if (!ok) return new Response("Bad signature", { status: 401 });

  try {
    const call = await getCallContext(key);
    if (!call || !STAGES_FOR_STEP[step as CallStep].includes(call.stage)) return xml(silentHangupTwiml());
    if (call.callSid && params.get("CallSid") !== call.callSid) return xml(silentHangupTwiml());
    const base = getCallConfig().baseUrl;
    const lang = isLang(q.get("l")) ? (q.get("l") as "hi" | "mr") : isLang(call.language) ? call.language : "hi";
    // The menu webhook only fires after <Play> finished (TwiML is Play then Gather), so the approved audio was heard through.
    if (step === "menu") await recordPlaybackCompleted(key).catch(() => undefined);
    const d = decide(step as CallStep, params.get("Digits"), lang, call.attempts);

    switch (d.kind) {
      case "no_response":
        if (await transition(key, ["queued", "answered"], "no_response")) await logEvent(key, "no_response", { reason: d.reason });
        return xml(silentHangupTwiml());
      case "goodbye":
        await transition(key, ["confirmed"], "done");
        await logEvent(key, "goodbye", { reason: d.reason });
        return xml(goodbyeTwiml());
      case "reprompt":
        await bumpAttempts(key, call.attempts + 1);
        return xml(menuRetryTwiml(stepUrl(base, key, "menu", lang), lang));
      case "assistance":
        await createAssistance({ prescriptionId: call.prescriptionId, patientId: call.patientId });
        await logEvent(key, "assistance");
        await transition(key, ["confirmed"], "done");
        return xml(assistanceTwiml());
      case "play": {
        // The stage flips to "confirmed" atomically, so a duplicated confirm webhook cannot start a second playback.
        if (d.event === "confirmed" && !(await transition(key, ["queued", "answered"], "confirmed"))) return xml(silentHangupTwiml());
        if (d.event === "confirmed") {
          try {
            const twiml = await registerApprovedCall({ prescriptionId: call.prescriptionId, revisionId: (await getStartContext(call.prescriptionId))?.currentRevisionId ?? "", callKey: key, from: getCallConfig().from, to: `+${call.to.replace(/\D/g, "")}`, direction: "outbound" });
            if (twiml) { await logEvent(key, "conversation_connected", { language: d.lang }); return xml(twiml); }
          } catch (e) { console.warn(`[calls] conversational handoff failed: ${(e as Error).message}`); }
        }
        const url = await approvedAudioUrl(call.prescriptionId, d.lang, base);
        await logEvent(key, d.event, { language: d.lang, played: !!url });
        if (!url) return xml(unavailableTwiml());
        return xml(audioMenuTwiml(url, stepUrl(base, key, "menu", d.lang), d.lang));
      }
    }
  } catch (e) {
    console.warn(`[calls] gather error: ${(e as Error).name}`);
    return xml(silentHangupTwiml());
  }
}
