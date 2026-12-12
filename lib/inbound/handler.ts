import "server-only";
import { accessCodeSecret, hashAccessCode } from "@/lib/confirm";
import { audioTokenSecret, signAudioToken } from "@/lib/audioToken";
import { getCallConfig } from "@/lib/calls/config";
import { conversationEnabled, registerApprovedCall } from "@/lib/calls/conversation";
import { xml } from "@/lib/calls/twiml";
import { verifiedTwilioRequest } from "@/lib/calls/verify";
import { latestAudioVersion } from "@/lib/db/audio";
import { createCallAssistance, linkInboundCall, lookupCode, recentFailures, recordAccessEvent } from "@/lib/db/inbound";
import { getCallContext, logEvent, transition } from "@/lib/db/calls";
import { MAX_TRIES, codePromptTwiml, codeStatus, endTwiml, hashCaller, hashesEqual, isLang, isLocked, languageMenuTwiml, parseCode, playTwiml, signGrant, verifyGrant, type Lang } from "./flow";

const PATH = "/api/inbound/voice";

/**
 * One webhook, several steps selected by ?step= (start | lang | code | menu). All per-call state is in the URL that
 * our own TwiML emitted (Twilio signs it), so nothing is held in memory. Digits are read and hashed, never logged or stored.
 */
export async function handleInbound(req: Request): Promise<Response> {
  const { ok, params } = await verifiedTwilioRequest(req);
  if (!ok) return new Response("Bad signature", { status: 401 });

  const q = new URL(req.url).searchParams;
  const step = q.get("step") ?? "start";
  const sid = params.get("CallSid") ?? "";
  const digits = params.get("Digits");
  const base = getCallConfig().baseUrl;
  const url = (s: string, extra: Record<string, string> = {}) => `${base}${PATH}?${new URLSearchParams({ step: s, ...extra })}`;
  const lang: Lang = isLang(q.get("lang")) ? (q.get("lang") as Lang) : "hi";
  const codeSecret = accessCodeSecret(), audioSecret = audioTokenSecret();
  if (!codeSecret || !audioSecret || !sid) return xml(endTwiml("unavailable", lang));
  const callerHash = hashCaller(params.get("From") ?? "", codeSecret);
  const ev = (type: string, more: { codeHash?: string; revisionId?: string; language?: string } = {}) => recordAccessEvent({ callSid: sid, type, callerHash, ...more });

  try {
    if (step === "start") {
      await ev("call_started");
      return xml(languageMenuTwiml(url("lang")));
    }

    if (step === "lang") {
      const l: Lang | null = digits === "1" ? "hi" : digits === "2" ? "mr" : null;
      if (!l) return xml(languageMenuTwiml(url("lang", q.get("g") ? { g: q.get("g")! } : {})));
      await ev("language", { language: l });
      const grant = verifyGrant(q.get("g"), codeSecret, sid); // language change after a valid code: replay without re-entering it
      if (grant) return await play(grant.h, l);
      return xml(codePromptTwiml(url("code", { lang: l, tries: "0" }), l));
    }

    if (step === "code") {
      const tries = Math.max(0, Math.min(MAX_TRIES, parseInt(q.get("tries") ?? "0", 10) || 0));
      const code = parseCode(digits);
      const codeHash = hashAccessCode(code ?? "invalid", codeSecret);
      const fails = await recentFailures(code ? codeHash : null, callerHash);
      if (isLocked(fails.code, fails.caller)) {
        await ev(fails.caller >= fails.code ? "caller_locked" : "code_locked", { codeHash: code ? codeHash : undefined, language: lang });
        return xml(endTwiml("locked", lang));
      }
      const row = code ? await lookupCode(codeHash) : null;
      // constant-time confirmation that the stored key equals the hash of what was typed
      const status = codeStatus(row && hashesEqual(row.code, codeHash) ? row : null);
      if (status === "not_found") {
        await ev("code_not_found", { codeHash: code ? codeHash : undefined, language: lang });
        if (tries + 1 >= MAX_TRIES) { await ev("max_tries", { language: lang }); return xml(endTwiml("tooMany", lang)); }
        return xml(codePromptTwiml(url("code", { lang, tries: String(tries + 1) }), lang, true));
      }
      if (status === "expired" || status === "revoked") {
        await ev(status === "expired" ? "code_expired" : "code_revoked", { codeHash, revisionId: row!.revisionId, language: lang });
        return xml(endTwiml(status, lang));
      }
      await ev("code_ok", { codeHash, revisionId: row!.revisionId, language: lang });
      if (row!.prescriptionId) await linkInboundCall(sid, row!.prescriptionId, row!.revisionId, lang);
      return await play(codeHash, lang);
    }

    if (step === "menu") {
      const grant = verifyGrant(q.get("g"), codeSecret, sid);
      if (!grant) return xml(endTwiml("unavailable", lang));
      if (digits === "1") return await play(grant.h, lang);
      if (digits === "3") return xml(languageMenuTwiml(url("lang", { g: q.get("g")! })));
      if (digits === "4" && conversationEnabled()) {
        const row = await lookupCode(grant.h);
        const key = `inbound:${sid}`;
        const call = await getCallContext(key);
        if (row?.current && row.prescriptionId && call?.callSid === sid) {
          try {
            const twiml = await registerApprovedCall({ prescriptionId: row.prescriptionId, revisionId: row.revisionId, callKey: key, from: params.get("From") ?? "", to: params.get("To") ?? "", direction: "inbound" });
            if (twiml) { await transition(key, ["answered"], "confirmed"); await logEvent(key, "conversation_connected", { language: lang }); return xml(twiml); }
          } catch (e) { console.warn(`[inbound] conversational handoff failed: ${(e as Error).message}`); }
        }
        return await play(grant.h, lang);
      }
      if (digits === "2") {
        const row = await lookupCode(grant.h);
        await createCallAssistance({ prescriptionId: row?.prescriptionId ?? null, patientId: row?.patientId ?? null });
        await ev("help_requested", { codeHash: grant.h, revisionId: row?.revisionId, language: lang });
        return xml(endTwiml("help", lang));
      }
      return xml(endTwiml("unavailable", lang)); // no/invalid key: end quietly
    }
  } catch (e) {
    console.error("inbound webhook error", (e as Error).name); // never the request body: it holds the typed code
    return xml(endTwiml("unavailable", lang));
  }
  return xml(endTwiml("unavailable", lang));

  /** Re-checks the code and that its revision is STILL the prescription's current confirmed one, then plays the latest approved clip. */
  async function play(codeHash: string, l: Lang): Promise<Response> {
    const row = await lookupCode(codeHash);
    const status = codeStatus(row);
    if (status === "expired" || status === "revoked") {
      await ev(status === "expired" ? "code_expired" : "code_revoked", { codeHash, revisionId: row?.revisionId, language: l });
      return xml(endTwiml(status, l));
    }
    if (status === "not_found" || !row) return xml(endTwiml("unavailable", l));
    if (!row.current) { // superseded or no longer confirmed: never played
      await ev("code_revoked", { codeHash, revisionId: row.revisionId, language: l });
      return xml(endTwiml("revoked", l));
    }
    const av = await latestAudioVersion(row.revisionId, l);
    if (av == null) {
      await ev("audio_unavailable", { codeHash, revisionId: row.revisionId, language: l });
      return xml(endTwiml("unavailable", l));
    }
    const token = signAudioToken({ rev: row.revisionId, lang: l, av }, audioSecret!);
    await ev("audio_played", { codeHash, revisionId: row.revisionId, language: l });
    return xml(playTwiml(`${base}/api/audio/${token}`, url("menu", { lang: l, g: signGrant({ h: codeHash, sid }, codeSecret!) }), l, conversationEnabled()));
  }
}
