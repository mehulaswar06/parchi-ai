import assert from "node:assert/strict";
import { decide, isMachine, MAX_MENU_ATTEMPTS, STAGES_FOR_STEP } from "../lib/calls/flow";
import { PHRASES, assistanceTwiml, audioMenuTwiml, goodbyeTwiml, greetingTwiml, menuRetryTwiml, silentHangupTwiml, stepUrl, unavailableTwiml } from "../lib/calls/twiml";

const base = "https://example.test";
const confirmUrl = stepUrl(base, "k1", "confirm", "hi");
assert.equal(confirmUrl, "https://example.test/api/calls/gather?k=k1&step=confirm&l=hi");

// 1. Pre-press-1 TwiML: no audio, nothing health-related.
const pre = [greetingTwiml(confirmUrl), silentHangupTwiml()];
const health = /(medicine|medication|tablet|capsule|syrup|dose|prescription|doctor|clinic|diagnos|health|illness|disease|patient|दवा|दवाई|गोली|खुराक|डॉक्टर|बीमार|इलाज|पर्ची|मरीज|औषध|गोळी|आजार)/i;
for (const t of pre) {
  assert.ok(!/<Play/i.test(t), "no <Play> before press 1");
  assert.ok(!/\/api\/audio\//.test(t), "no audio URL before press 1");
  assert.ok(!health.test(t), `health term in pre-press-1 TwiML: ${t.match(health)?.[0]}`);
}
assert.ok(/<Gather[^>]*numDigits="1"/.test(pre[0]) && pre[0].includes("step=confirm"));
assert.ok(!/<Say|<Play/.test(silentHangupTwiml()));
// The fixed phrases used outside the audio must be neutral too (menu text only follows the audio).
for (const k of ["greeting_hi", "greeting_en", "unavailable_hi", "goodbye_hi", "assistance_hi"] as const) assert.ok(!health.test(PHRASES[k]), k);

// 2. State machine: confirm step.
assert.deepEqual(decide("confirm", "1", "hi", 0), { kind: "play", lang: "hi", event: "confirmed" });
for (const d of ["2", "3", "0", "*", "#"]) assert.deepEqual(decide("confirm", d, "hi", 0), { kind: "no_response", reason: "not_confirmed" });
for (const d of [null, undefined, "", " "]) assert.deepEqual(decide("confirm", d, "mr", 0), { kind: "no_response", reason: "no_input" });

// 3. Menu step.
assert.deepEqual(decide("menu", "1", "mr", 0), { kind: "play", lang: "mr", event: "replay" });
assert.deepEqual(decide("menu", "2", "mr", 0), { kind: "assistance" });
assert.deepEqual(decide("menu", "3", "hi", 0), { kind: "play", lang: "mr", event: "language_switch" });
assert.deepEqual(decide("menu", "3", "mr", 0), { kind: "play", lang: "hi", event: "language_switch" });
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

console.log("outbound-check: ok");
