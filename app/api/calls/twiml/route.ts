import { getCallConfig } from "@/lib/calls/config";
import { isLang, isMachine } from "@/lib/calls/flow";
import { greetingTwiml, silentHangupTwiml, stepUrl, xml } from "@/lib/calls/twiml";
import { verifiedTwilioRequest } from "@/lib/calls/verify";
import { getCallContext, logEvent, transition } from "@/lib/db/calls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Voice webhook Twilio fetches when the callee answers. Off unless PARCHI_ENABLE_CALLS=true.
 *  - With ?k=<call key>: signature-checked. Returns ONLY the neutral greeting ("press 1"); nothing health-related.
 *    If Twilio reports the answerer is a machine/voicemail (AnsweredBy, when machine detection is on), it hangs up silently.
 *  - Without a key: the static sample test-call message (no patient data, nothing to protect).
 */
const TEST_TWIML =
  `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Pause length="1"/>
  <Say language="hi-IN">नमस्ते, यह Parchi की नमूना टेस्ट कॉल है। यह सिर्फ़ जाँच के लिए है।</Say>
  <Pause length="1"/>
  <Say language="en-IN">This is a sample Parchi test call. If you can hear this, voice calling works. Goodbye.</Say>
</Response>`;

async function handle(req: Request) {
  if (process.env.PARCHI_ENABLE_CALLS !== "true") return new Response("Calls are not enabled on this server.", { status: 503 });
  const key = new URL(req.url).searchParams.get("k");
  if (!key) return xml(TEST_TWIML);

  const { ok, params } = await verifiedTwilioRequest(req);
  if (!ok) return new Response("Bad signature", { status: 401 });
  try {
    const call = await getCallContext(key);
    if (!call) return xml(silentHangupTwiml());
    if (isMachine(params.get("AnsweredBy"))) {
      if (await transition(key, ["queued", "answered"], "no_response")) await logEvent(key, "no_response", { reason: "machine" });
      return xml(silentHangupTwiml());
    }
    if (await transition(key, ["queued"], "answered")) await logEvent(key, "answered");
    const lang = isLang(call.language) ? call.language : "hi";
    return xml(greetingTwiml(stepUrl(getCallConfig().baseUrl, key, "confirm", lang)));
  } catch (e) {
    console.warn(`[calls] twiml error: ${(e as Error).name}`);
    return xml(silentHangupTwiml()); // fail closed: say nothing
  }
}

export const GET = handle;
export const POST = handle;
