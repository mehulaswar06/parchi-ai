/**
 * Twilio voice smoke test: places ONE call that speaks a short Hindi + English test message, then hangs up.
 * Needs no public URL: the TwiML is sent inline with the call request.
 *
 *   npx tsx --env-file=.env.local scripts/call-test.ts <to-number> [--dry-run]
 *
 * Env: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_VOICE_FROM (your Twilio number, E.164),
 *      WHATSAPP_ALLOWED_NUMBERS (the destination must be listed; reused as the demo allow-list).
 * Trial accounts can only call verified numbers and Twilio plays a trial announcement first.
 * The auth token is never printed.
 */
const args = process.argv.slice(2);
const dry = args.includes("--dry-run");
const toArg = args.find((a) => !a.startsWith("--"));

const env = (k: string) => process.env[k]?.trim() ?? "";
const sid = env("TWILIO_ACCOUNT_SID"), token = env("TWILIO_AUTH_TOKEN"), from = env("TWILIO_VOICE_FROM");
const twimlUrl = env("TWILIO_TEST_TWIML_URL"); // optional: https URL that returns TwiML (TwiML Bin); needed on trial accounts
if (twimlUrl && !/^https:\/\/[\w.-]+\.twil\.io\/|^https:\/\/handler\.twilio\.com\/|^https?:\/\/demo\.twilio\.com\/docs\/voice\.xml$|^https:\/\/[\w-]+\.trycloudflare\.com\/api\/calls\/twiml$/.test(twimlUrl)) die("TWILIO_TEST_TWIML_URL must be a TwiML Bin, a Twilio Function URL, Twilio's demo voice.xml, or this app's /api/calls/twiml behind a trycloudflare.com tunnel.");
const allowed = env("WHATSAPP_ALLOWED_NUMBERS").split(",").map((n) => n.replace(/\D/g, "")).filter(Boolean);

function die(msg: string): never { console.error(`✗ ${msg}`); process.exit(1); }

if (!toArg) die("Usage: npx tsx --env-file=.env.local scripts/call-test.ts <to-number e.g. +919999999999> [--dry-run]");
const toDigits = toArg.replace(/\D/g, "");
if (toDigits.length < 8 || toDigits.length > 15) die("The destination number does not look valid.");
const to = `+${toDigits}`;
if (!allowed.includes(toDigits)) die("That number is not in WHATSAPP_ALLOWED_NUMBERS. Add it there first; nothing was called.");
const missing = [!sid && "TWILIO_ACCOUNT_SID", !token && "TWILIO_AUTH_TOKEN", !from && "TWILIO_VOICE_FROM"].filter(Boolean);
if (missing.length && !dry) die(`Missing env: ${missing.join(", ")}`);

const twiml =
  `<Response><Pause length="1"/>` +
  `<Say language="hi-IN">नमस्ते, यह Parchi की नमूना टेस्ट कॉल है। यह सिर्फ़ जाँच के लिए है।</Say>` +
  `<Pause length="1"/>` +
  `<Say language="en-IN">This is a sample Parchi test call. If you can hear this, voice calling works. Goodbye.</Say>` +
  `</Response>`;

if (dry) {
  console.log(`Dry run, no call placed.\n  from: ${from || "(TWILIO_VOICE_FROM not set)"}\n  to:   ${to}\n  twiml: ${twiml}`);
  if (missing.length) console.log(`  note: would fail, missing env: ${missing.join(", ")}`);
  process.exit(0);
}

async function main() {
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Calls.json`, {
    method: "POST",
    headers: { authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" },
    // Trial accounts reject inline TwiML ("limited parameter access"), so prefer a hosted URL (e.g. a TwiML Bin) when set.
    body: new URLSearchParams({ To: to, From: from, ...(twimlUrl ? { Url: twimlUrl } : { Twiml: twiml }) }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json().catch(() => ({}))) as { sid?: string; status?: string; code?: number; message?: string };
  if (!res.ok || !body.sid) {
    const hint =
      res.status === 401 ? "Twilio rejected the account SID / auth token."
      : body.code === 21608 ? "Trial account: the destination number must be verified in the Twilio console."
      : body.code === 21215 || body.code === 13227 ? "Voice geo permissions: enable the destination country in the Twilio console."
      : body.code === 21212 || body.code === 21606 ? "TWILIO_VOICE_FROM is not a voice-capable Twilio number on this account."
      : "";
    die(`Twilio call failed (HTTP ${res.status}${body.code ? `, code ${body.code}` : ""}): ${body.message ?? "no message"} ${hint}`.trim());
  }
  console.log(`✓ Call placed (status: ${body.status}). SID ${body.sid}. Your phone should ring shortly.`);
  console.log("  Check progress: Twilio console → Monitor → Logs → Calls.");
}

main().catch((e) => die(`Network error: ${(e as Error).name}`));
