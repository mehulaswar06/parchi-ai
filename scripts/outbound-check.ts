import assert from "node:assert/strict";
import { decide, isMachine, MAX_MENU_ATTEMPTS, parsePin, parseSpokenPin, STAGES_FOR_STEP } from "../lib/calls/flow";
import { PROMPT_AUDIO } from "../lib/calls/promptAudio.generated";
import { PHRASES, phraseSha, speak, assistanceTwiml, audioMenuTwiml, goodbyeTwiml, greetingTwiml, languageMenuTwiml, menuRetryTwiml, pinFailedTwiml, pinPromptTwiml, silentHangupTwiml, stepUrl, unavailableTwiml } from "../lib/calls/twiml";

const base = "https://example.test";
const confirmUrl = stepUrl(base, "k1", "confirm", "hi");
assert.equal(confirmUrl, "https://example.test/api/calls/gather?k=k1&step=confirm&l=hi");

// 1. Pre-press-1 TwiML: no audio, nothing health-related.
// Everything before a verified PIN: greeting, PIN prompts (first / retry / language), PIN failure, language menu.
const pinUrl = stepUrl(base, "k1", "pin", "hi");
const pre = [greetingTwiml(confirmUrl), silentHangupTwiml(), ...(["first", "retry", "incomplete", "language"] as const).flatMap((r) => [pinPromptTwiml(pinUrl, "hi", r), pinPromptTwiml(pinUrl, "mr", r)]), pinFailedTwiml(), languageMenuTwiml(stepUrl(base, "k1", "lang", "hi"), false), languageMenuTwiml(stepUrl(base, "k1", "lang", "hi"), true)];
const health = /(medicine|medication|tablet|capsule|syrup|dose|prescription|doctor|clinic|diagnos|health|illness|disease|patient|दवा|दवाई|गोली|खुराक|डॉक्टर|बीमार|इलाज|पर्ची|मरीज|औषध|गोळी|आजार)/i;
for (const t of pre) {
  assert.ok(!/<Play/i.test(t), "no <Play> before press 1");
  assert.ok(!/\/api\/audio\//.test(t), "no audio URL before press 1");
  assert.ok(!health.test(t), `health term in pre-press-1 TwiML: ${t.match(health)?.[0]}`);
}
assert.ok(/<Gather[^>]*numDigits="1"/.test(pre[0]) && pre[0].includes("step=confirm"));
assert.ok(!/<Say|<Play/.test(silentHangupTwiml()));
// The fixed phrases used outside the audio must be neutral too (menu text only follows the audio).
// Every fixed phrase (spoken or pre-recorded) is free of health words.
for (const k of Object.keys(PHRASES) as (keyof typeof PHRASES)[]) assert.ok(!health.test(PHRASES[k]), k);

// 2. State machine: confirm step.
// Press 1 never plays audio: it only asks for the PIN.
assert.deepEqual(decide("confirm", "1", "hi", 0), { kind: "pin_prompt", lang: "hi", reason: "first" });
for (const d of ["2", "3", "0", "*", "#"]) assert.deepEqual(decide("confirm", d, "hi", 0), { kind: "no_response", reason: "not_confirmed" });
for (const d of [null, undefined, "", " "]) assert.deepEqual(decide("confirm", d, "mr", 0), { kind: "no_response", reason: "no_input" });

// 3. Menu step.
assert.deepEqual(decide("menu", "1", "mr", 0), { kind: "play", lang: "mr", event: "replay" });
assert.deepEqual(decide("menu", "2", "mr", 0), { kind: "assistance" });
assert.deepEqual(decide("menu", "3", "hi", 0), { kind: "language_menu", retry: false });
// Choosing a language asks for the same PIN again; nothing plays before it.
assert.deepEqual(decide("lang", "1", "mr", 0), { kind: "pin_prompt", lang: "hi", reason: "language" });
assert.deepEqual(decide("lang", "2", "hi", 0), { kind: "pin_prompt", lang: "mr", reason: "language" });
assert.deepEqual(decide("lang", "7", "hi", 0), { kind: "language_menu", retry: true });
assert.deepEqual(decide("lang", "7", "hi", MAX_MENU_ATTEMPTS - 1), { kind: "goodbye", reason: "too_many_invalid" });
assert.deepEqual(decide("lang", null, "hi", 0), { kind: "goodbye", reason: "no_input" });
// PIN parsing: exactly six digits.
assert.equal(parsePin("123456"), "123456");
for (const bad of [null, "", "12345", "1234567", "12345a", "12 3456"]) assert.equal(parsePin(bad), null);
assert.ok(/numDigits="6"/.test(pinPromptTwiml(pinUrl, "hi", "first")) && pinPromptTwiml(pinUrl, "hi", "first").includes("step=pin"));
assert.deepEqual(STAGES_FOR_STEP.lang, ["confirmed"]);
assert.deepEqual(STAGES_FOR_STEP.pin, ["queued", "answered", "confirmed"]);
assert.deepEqual(decide("menu", null, "hi", 0), { kind: "goodbye", reason: "no_input" });
assert.deepEqual(decide("menu", "9", "hi", 0), { kind: "reprompt" });
assert.deepEqual(decide("menu", "9", "hi", MAX_MENU_ATTEMPTS - 1), { kind: "goodbye", reason: "too_many_invalid" });
assert.deepEqual(STAGES_FOR_STEP.menu, ["confirmed"]); // audio/menu can only follow a recorded confirm
assert.ok(!STAGES_FOR_STEP.confirm.includes("confirmed"));

// 4. Voicemail / answering machine.
for (const a of ["machine_start", "machine_end_beep", "machine_end_silence", "machine_end_other", "fax"]) assert.ok(isMachine(a), a);
for (const a of ["human", "unknown", "", null, undefined]) assert.ok(!isMachine(a), String(a));

// 5. Post-press-1 builders.
const audio = audioMenuTwiml("https://example.test/api/audio/tok", stepUrl(base, "k1", "menu", "hi"), "hi");
assert.ok(audio.indexOf("<Play>") < audio.indexOf("<Gather") && audio.includes("step=menu") && audio.includes("&amp;l=hi"));
assert.ok(menuRetryTwiml(stepUrl(base, "k1", "menu", "mr"), "mr").includes("<Gather"));
for (const t of [assistanceTwiml(), unavailableTwiml(), goodbyeTwiml()]) assert.ok(t.includes("<Hangup/>") && !/<Play/.test(t));


// Fixed phrases use the pre-generated ElevenLabs recording only for the current text and a public HTTPS base.
{
  const env = { PARCHI_PUBLIC_BASE_URL: "https://example.test/" };
  for (const k of Object.keys(PHRASES) as (keyof typeof PHRASES)[]) {
    const e = PROMPT_AUDIO[k];
    if (e && e.sha === phraseSha(k)) assert.equal(speak(k, env), `<Play>https://example.test/call-prompts/${e.file}</Play>`);
    else assert.ok(speak(k, env).startsWith("<Say"));
    assert.ok(speak(k, { ...env, PARCHI_CALL_PROMPT_AUDIO: "false" }).startsWith("<Say"));
    assert.ok(speak(k, {}).startsWith("<Say"), "no base URL -> <Say>");
  }
  assert.ok(speak("pin_mr", env).length > 0 && !speak("greeting_en", { PARCHI_CALL_PROMPT_AUDIO: "false" }).includes("hi-IN"));
}

// The code may be spoken instead of pressed: digits, Devanagari digits and digit words in en/hi/mr; exactly six.
for (const [t, want] of [["4 8 2 9 1 7", "482917"], ["एक दो तीन चार पाँच छह", "123456"], ["ek do teen char paanch chhe", "123456"], ["one two three four five six", "123456"], ["एक दोन तीन चार पाच सहा", "123456"], ["४८२ ९१७", "482917"], ["48 29 17", "482917"], ["1 2 3", null], ["1234567", null], ["", null], [null, null], ["mera code hai", null]] as const)
  assert.equal(parseSpokenPin(t), want, String(t));
{ const t = pinPromptTwiml(stepUrl(base, "k1", "pin", "hi"), "hi", "first"); assert.ok(t.includes('input="dtmf speech"') && t.includes('numDigits="6"') && t.includes('language="hi-IN"')); }
console.log("outbound-check: ok");
