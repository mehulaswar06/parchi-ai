import { getCallConfig } from "@/lib/calls/config";
import { decide, isCallStep, isLang, parsePin, parseSpokenPin, PIN_MAX_ATTEMPTS, PIN_MAX_INCOMPLETE, STAGES_FOR_STEP } from "@/lib/calls/flow";
import { approvedAudioUrl } from "@/lib/calls/playback";
import { pinFailures, pinMatchesCall } from "@/lib/calls/pin";
import { assistanceTwiml, audioMenuTwiml, goodbyeTwiml, languageMenuTwiml, menuRetryTwiml, pinFailedTwiml, pinPromptTwiml, silentHangupTwiml, stepUrl, unavailableTwiml, xml } from "@/lib/calls/twiml";
import { verifiedTwilioRequest } from "@/lib/calls/verify";
import { markNeedsAttention } from "@/lib/data/attention";
import { bumpAttempts, createAssistance, getCallContext, getCallStartedRevision, logEvent, recordPlaybackCompleted, transition } from "@/lib/db/calls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Key-press webhook (POST, signature-checked). Fails closed (silent hangup). Key presses and PINs are never logged or stored.
 *  ?step=confirm: only a 1 moves on, to the PIN prompt; anything else (or silence) logs no_response and plays nothing.
 *  ?step=pin: the 6-digit prescription PIN of this call's own current approved revision. Only a valid PIN plays the approved
 *    audio; PIN_MAX_ATTEMPTS failures end the call. A language change asks for the same PIN again before playing.
 *  ?step=menu: 1 replay, 2 assistance request (shown on the patient's Activity page), 3 choose a language.
 *  ?step=lang: 1 Hindi, 2 Marathi, then the PIN again.
 */
export async function POST(req: Request) {
  if (process.env.PARCHI_ENABLE_CALLS !== "true") return new Response("Calls are not enabled on this server.", { status: 503 });
  const q = new URL(req.url).searchParams;
  const key = q.get("k") ?? "";
  const step = q.get("step");
  if (!isCallStep(step)) return new Response("Bad request", { status: 400 });
  const { ok, params } = await verifiedTwilioRequest(req);
  if (!ok) return new Response("Bad signature", { status: 401 });

  try {
    const call = await getCallContext(key);
    if (!call || !STAGES_FOR_STEP[step].includes(call.stage)) return xml(silentHangupTwiml());
    if (call.callSid && params.get("CallSid") !== call.callSid) return xml(silentHangupTwiml());
    const base = getCallConfig().baseUrl;
    const lang = isLang(q.get("l")) ? (q.get("l") as "hi" | "mr") : isLang(call.language) ? call.language : "hi";
    // The menu webhook only fires after <Play> finished (TwiML is Play then Gather), so the approved audio was heard through.
    if (step === "menu") await recordPlaybackCompleted(key).catch(() => undefined);

    if (step === "pin") {
      const languageChange = call.stage === "confirmed";
      // Pressed (Digits) or spoken (SpeechResult). Only the channel and digit count are recorded, never the digits.
      const pressed = params.get("Digits")?.trim() ?? "";
      const spoken = params.get("SpeechResult") ?? "";
      const pin = parsePin(pressed) ?? parseSpokenPin(spoken);
      const via = pressed ? "keypad" : spoken ? "speech" : "none";
      const received = pressed ? pressed.replace(/\D/g, "").length : (spoken.match(/\d/g)?.length ?? 0);
      // Fewer than 6 digits (dropped key tones on mobile networks, or a timeout) cannot match any code: ask again slowly
      // without using up one of the PIN attempts, a limited number of times.
      if (!pin && (await pinFailures(key, "pin_incomplete")) < PIN_MAX_INCOMPLETE) {
        await logEvent(key, "pin_incomplete", { via, received });
        return xml(pinPromptTwiml(stepUrl(base, key, "pin", lang), lang, "incomplete"));
      }
      const valid = await pinMatchesCall(call.prescriptionId, await getCallStartedRevision(key), pin);
      if (!valid) {
        const failures = (await pinFailures(key)) + 1;
        await logEvent(key, "pin_failed", { attempt: failures, via, received: pin ? 6 : received });
        if (failures < PIN_MAX_ATTEMPTS) return xml(pinPromptTwiml(stepUrl(base, key, "pin", lang), lang, "retry"));
        if (languageChange) await transition(key, ["confirmed"], "done");
        else await transition(key, ["queued", "answered"], "no_response");
        await logEvent(key, languageChange ? "goodbye" : "no_response", { reason: "pin_failed" });
        return xml(pinFailedTwiml(lang));
      }
      // The first valid PIN flips the stage to "confirmed" atomically, so a duplicated webhook cannot start a second playback.
      if (!languageChange && !(await transition(key, ["queued", "answered"], "confirmed"))) return xml(silentHangupTwiml());
      const url = await approvedAudioUrl(call.prescriptionId, lang, base);
      await logEvent(key, languageChange ? "language_switch" : "confirmed", { language: lang, played: !!url, pinVerified: true });
      if (!url) return xml(unavailableTwiml(lang));
      return xml(audioMenuTwiml(url, stepUrl(base, key, "menu", lang), lang));
    }

    const d = decide(step, params.get("Digits"), lang, call.attempts);

    switch (d.kind) {
      case "no_response":
        if (await transition(key, ["queued", "answered"], "no_response")) await logEvent(key, "no_response", { reason: d.reason });
        return xml(silentHangupTwiml());
      case "goodbye":
        await transition(key, ["confirmed"], "done");
        await logEvent(key, "goodbye", { reason: d.reason });
        return xml(goodbyeTwiml(lang));
      case "reprompt":
        await bumpAttempts(key, call.attempts + 1);
        return xml(menuRetryTwiml(stepUrl(base, key, "menu", lang), lang));
      case "pin_prompt":
        if (d.reason === "first") await logEvent(key, "pin_requested");
        return xml(pinPromptTwiml(stepUrl(base, key, "pin", d.lang), d.lang, d.reason));
      case "language_menu":
        if (d.retry) await bumpAttempts(key, call.attempts + 1);
        return xml(languageMenuTwiml(stepUrl(base, key, "lang", lang), d.retry, lang));
      case "assistance":
        await createAssistance({ prescriptionId: call.prescriptionId, patientId: call.patientId });
        await markNeedsAttention(call.prescriptionId); // shows on the dashboard / Follow-ups without the call dialog open
        await logEvent(key, "assistance");
        await transition(key, ["confirmed"], "done");
        return xml(assistanceTwiml(lang));
      case "play": {
        const url = await approvedAudioUrl(call.prescriptionId, d.lang, base);
        await logEvent(key, d.event, { language: d.lang, played: !!url });
        if (!url) return xml(unavailableTwiml(d.lang));
        return xml(audioMenuTwiml(url, stepUrl(base, key, "menu", d.lang), d.lang));
      }
    }
  } catch (e) {
    console.warn(`[calls] gather error: ${(e as Error).name}`);
    return xml(silentHangupTwiml());
  }
}
