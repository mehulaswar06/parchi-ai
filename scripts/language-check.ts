import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { signAudioToken, verifyAudioToken } from "../lib/audioToken";
import { ALL_LANGUAGE_CODES, LANGUAGES, LANGUAGE_CODES, LANGUAGE_LIST, isLanguage, languageLabel } from "../lib/languages";
import { approvedSpeechText, ttsBody, ttsEndpoint } from "../lib/voice/tts";
import { buildPatientScript, scriptToSpeech } from "../lib/script";
import { numberToWords, ordinalMedicine, spokenDose, spokenMedicineName, spokenStrength } from "../lib/spoken";
import { FREQUENCIES, TIMINGS } from "../lib/vocab";
import { PatientInputSchema } from "../lib/data/models";
import { buildMessageText } from "../lib/whatsapp/format";
import { getTtsConfig } from "../lib/voice/config";
import { placeBolnaCall } from "../lib/calls/bolna";
import { computeGolden, type GoldenFile } from "./language-cases";
import type { DraftMedicine, DraftState } from "../lib/types";

// ---- 1. Hindi and Marathi are byte-identical to the pre-registry behaviour (fixture captured from git HEAD before the refactor)
const want = JSON.parse(readFileSync(join(process.cwd(), "scripts/fixtures/language-golden.json"), "utf8")) as GoldenFile;
const got = computeGolden(["hi", "mr"]);
for (const l of ["hi", "mr"] as const) {
  assert.equal(got.numbers[l], want.numbers[l], `${l}: numberToWords 1..9999 changed`);
  assert.deepEqual(got.strengths[l], want.strengths[l], `${l}: strengths changed`);
  assert.deepEqual(got.doses[l], want.doses[l], `${l}: doses changed`);
  assert.deepEqual(got.names[l], want.names[l], `${l}: names changed`);
  assert.deepEqual(got.ordinals[l], want.ordinals[l], `${l}: ordinals changed`);
  const ids = Object.keys(want.scripts[l]);
  assert.ok(ids.length > 300, "golden cases present");
  for (const id of ids) assert.equal(got.scripts[l][id], want.scripts[l][id], `${l}: script case ${id} changed`);
  assert.deepEqual(Object.keys(got.scripts[l]), ids);
}

// ---- 2. Registry shape: supported set, and every pack is complete
// Exposed set = Hindi, Marathi, English. Kannada is registered (pack kept) but gated off: absent from every picker / enum / snapshot.
assert.deepEqual(ALL_LANGUAGE_CODES, ["hi", "mr", "kn", "en"]);
assert.deepEqual(LANGUAGE_CODES, ["hi", "mr", "en"]);
assert.deepEqual(LANGUAGE_LIST.map((p) => p.code), ["hi", "mr", "en"]);
assert.equal(LANGUAGES.kn.enabled, false);
assert.ok(isLanguage("hi") && isLanguage("mr") && isLanguage("en") && !isLanguage("kn") && !isLanguage("ta") && !isLanguage("toString") && !isLanguage(null));
assert.equal(languageLabel("en"), "English");
assert.equal(languageLabel("kn"), "ಕನ್ನಡ Kannada");
for (const c of ALL_LANGUAGE_CODES) {
  const p = LANGUAGES[c];
  assert.equal(p.code, c);
  for (const f of FREQUENCIES) assert.ok(p.frequency[f.code], `${c}: missing frequency phrase ${f.code}`);
  for (const t of TIMINGS) assert.ok(p.timing[t.code], `${c}: missing timing phrase ${t.code}`);
  assert.equal(p.script.slots[3].length, 3); assert.equal(p.script.slots[4].length, 4);
  assert.ok(p.script.ordinals.length >= 5 && p.voiceEnvSuffix && p.locale && p.ttsLanguageCode && p.whatsapp.footer && p.whatsapp.voiceCaption);
  // number words: every integer 1..9999 is spoken without digits, non-empty, and distinct from its neighbour
  let prev = "";
  for (let n = 1; n <= 9999; n++) {
    const w = numberToWords(n, c);
    assert.ok(w && !/\d/.test(w) && w !== prev, `${c}: bad number words for ${n}: "${w}"`);
    prev = w;
  }
  assert.equal(numberToWords(0, c), "0"); assert.equal(numberToWords(10000, c), "10000"); assert.equal(numberToWords(21.8, c), "21.8");
}
assert.ok(LANGUAGES.kn.needsNativeReview, "Kannada wording must stay flagged until a native speaker reviews it");

// ---- 3. English
assert.deepEqual([1, 11, 21, 100, 101, 650, 1000, 1234, 9999].map((n) => numberToWords(n, "en")),
  ["one", "eleven", "twenty one", "one hundred", "one hundred and one", "six hundred and fifty", "one thousand", "one thousand two hundred and thirty four", "nine thousand nine hundred and ninety nine"]);
assert.equal(spokenStrength("650 mg", "en"), "six hundred and fifty milligrams");
assert.equal(spokenStrength("400/325 mg", "en"), "400/325 milligrams");
assert.equal(spokenDose("1 tablet", "en"), "one tablet"); assert.equal(spokenDose("2 tablets", "en"), "two tablets"); assert.equal(spokenDose("½ tablet", "en"), "half a tablet");
assert.equal(spokenMedicineName("Metformin", "en"), "Metformin"); assert.equal(ordinalMedicine(1, "en"), "Second medicine"); assert.equal(ordinalMedicine(6, "en"), "Medicine seven");

// ---- 4. Kannada (wording needs native-speaker review; these pin the deterministic structure, not clinical correctness)
assert.deepEqual([1, 5, 11, 20, 21, 45, 90, 99, 100, 101, 650, 1000, 1234, 2500].map((n) => numberToWords(n, "kn")),
  ["ಒಂದು", "ಐದು", "ಹನ್ನೊಂದು", "ಇಪ್ಪತ್ತು", "ಇಪ್ಪತ್ತೊಂದು", "ನಲವತ್ತೈದು", "ತೊಂಬತ್ತು", "ತೊಂಬತ್ತೊಂಬತ್ತು", "ನೂರು", "ನೂರ ಒಂದು", "ಆರುನೂರ ಐವತ್ತು", "ಒಂದು ಸಾವಿರ", "ಒಂದು ಸಾವಿರದ ಇನ್ನೂರ ಮೂವತ್ತನಾಲ್ಕು", "ಎರಡು ಸಾವಿರದ ಐನೂರು"]);
assert.equal(spokenStrength("500 mg", "kn"), "ಐನೂರು ಮಿಲಿಗ್ರಾಂ");
assert.equal(spokenDose("2 tablets", "kn"), "ಎರಡು ಮಾತ್ರೆಗಳು"); assert.equal(spokenDose("½ tablet", "kn"), "ಅರ್ಧ ಮಾತ್ರೆ");
assert.equal(spokenMedicineName("paracetamol", "kn"), "ಪ್ಯಾರಾಸಿಟಮಾಲ್"); assert.equal(spokenMedicineName("Dolo 650", "kn"), "Dolo 650");

// ---- 5. Per-language scripts for one confirmed draft: exact text for kn and en, values intact everywhere
const med = (o: Partial<DraftMedicine>) => ({ id: "m", catalogId: null, nameVerified: false, spoken: "", clarify: [], notes: [], name: "Metformin", strength: "500 mg", dose: "2 tablets", frequency: "Twice a day — morning & evening (BD)", timing: "After food", duration_days: 5, ...o }) as DraftMedicine;
const draft: DraftState = { diagnosis: null, medicines: [med({}), med({ name: "Paracetamol", strength: "650 mg", dose: "½ tablet", frequency: "1-0-1", timing: null, duration_days: 1 })], advice: ["Drink water."], follow_up_days: 7 };
const patient = { name: "Asha (Synthetic)" };
assert.equal(scriptToSpeech(buildPatientScript(draft, patient, "en", { spoken: true })), [
  "Hello Asha. This is a sample demo message. Your doctor has written these medicines for you.",
  "First medicine: Metformin five hundred milligrams, two tablets, twice a day, morning and evening, after food, for five days.",
  "Second medicine: Paracetamol six hundred and fifty milligrams, half a tablet, morning 1, afternoon 0, night 1, for one day.",
  "Doctor's advice, exactly as written: Drink water.",
  "Please come back for a check-up after seven days.",
  "If you have any questions, ask your doctor.",
].join("\n"));
assert.equal(scriptToSpeech(buildPatientScript(draft, patient, "en")), [
  "Hello Asha. This is a sample demo message. Your doctor has written these medicines for you.",
  "1. Metformin 500 mg, 2 tablets, twice a day, morning and evening, after food, for 5 days.",
  "2. Paracetamol 650 mg, half a tablet, morning 1, afternoon 0, night 1, for 1 day.",
  "Doctor's advice, exactly as written: Drink water.",
  "Please come back for a check-up after 7 days.",
  "If you have any questions, ask your doctor.",
].join("\n"));
assert.equal(scriptToSpeech(buildPatientScript(draft, patient, "kn", { spoken: true })), [
  "ನಮಸ್ಕಾರ Asha. ಇದು ಒಂದು ಮಾದರಿ ಡೆಮೊ ಸಂದೇಶ. ವೈದ್ಯರು ನಿಮಗಾಗಿ ಈ ಔಷಧಗಳನ್ನು ಬರೆದಿದ್ದಾರೆ.",
  "ಮೊದಲ ಔಷಧ: ಮೆಟ್ಫಾರ್ಮಿನ್ ಐನೂರು ಮಿಲಿಗ್ರಾಂ, ಎರಡು ಮಾತ್ರೆಗಳು, ದಿನಕ್ಕೆ ಎರಡು ಬಾರಿ, ಬೆಳಿಗ್ಗೆ ಮತ್ತು ಸಂಜೆ, ಊಟದ ನಂತರ, ಐದು ದಿನಗಳ ಕಾಲ.",
  "ಎರಡನೇ ಔಷಧ: ಪ್ಯಾರಾಸಿಟಮಾಲ್ ಆರುನೂರ ಐವತ್ತು ಮಿಲಿಗ್ರಾಂ, ಅರ್ಧ ಮಾತ್ರೆ, ಬೆಳಿಗ್ಗೆ 1, ಮಧ್ಯಾಹ್ನ 0, ರಾತ್ರಿ 1, ಒಂದು ದಿನದ ಕಾಲ.",
  "ವೈದ್ಯರ ಸಲಹೆ, ಬರೆದಿರುವಂತೆಯೇ: Drink water.",
  "ಏಳು ದಿನಗಳ ನಂತರ ಮತ್ತೆ ತೋರಿಸಲು ಬನ್ನಿ.",
  "ಯಾವುದೇ ಪ್ರಶ್ನೆ ಇದ್ದರೆ ನಿಮ್ಮ ವೈದ್ಯರನ್ನು ಕೇಳಿ.",
].join("\n"));
for (const l of ALL_LANGUAGE_CODES) {
  const lines = buildPatientScript(draft, patient, l, { spoken: true });
  assert.deepEqual(lines.map((x) => x.kind), ["intro", "medicine", "medicine", "advice", "followup", "close"], `${l}: line structure`);
  assert.ok(lines[3].text.endsWith("Drink water."), `${l}: advice is verbatim`);
  assert.ok(!lines.some((x) => x.text.includes("Asha (")), `${l}: synthetic suffix stripped`);
  const plain = buildPatientScript(draft, patient, l);
  assert.ok(plain[1].text.includes("500 mg") && plain[2].text.includes("650 mg"), `${l}: written script keeps the confirmed strengths`);
  assert.ok(plain[1].text.startsWith("1. ") && plain[1].text.includes("2 "), `${l}: written dose count kept`);
}
// the 1-day / many-day wording differs, never the number
assert.ok(buildPatientScript({ ...draft, follow_up_days: 1 }, patient, "en")[4].text.includes("after 1 day."));

// ---- 6. Everything that validates a language accepts hi/mr/en and rejects kn (gated) and the rest
for (const l of ["hi", "mr", "en"]) assert.ok(PatientInputSchema.safeParse({ id: "p-abc1", name: "Asha", age: 30, sex: "F", language: l, phone: "", consent: true }).success, `patient schema accepts ${l}`);
assert.ok(!PatientInputSchema.safeParse({ id: "p-abc1", name: "Asha", age: 30, sex: "F", language: "kn", phone: "", consent: true }).success, "kn is not exposed");
assert.ok(!PatientInputSchema.safeParse({ id: "p-abc1", name: "Asha", age: 30, sex: "F", language: "ta", phone: "", consent: true }).success);
for (const l of LANGUAGE_CODES) {
  const tok = signAudioToken({ rev: "r1", lang: l, av: 1 }, "secret");
  assert.equal(verifyAudioToken(tok, "secret")?.lang, l, `audio token round-trips ${l}`);
}
for (const bad of ["ta", "kn"]) assert.equal(verifyAudioToken(signAudioToken({ rev: "r1", lang: bad as never, av: 1 }, "secret"), "secret"), null, `audio token rejects ${bad}`);
for (const l of LANGUAGE_CODES) assert.ok(buildMessageText([{ kind: "intro", text: "x" }], l).includes("STOP"));

// ---- 7. TTS voices come from the registry env pattern (no invented ids); per-language gating
const saved = { ...process.env };
for (const k of Object.keys(process.env)) if (k.startsWith("ELEVENLABS_TTS_VOICE_ID")) delete process.env[k];
process.env.ELEVENLABS_API_KEY = "k";
let cfg = getTtsConfig();
assert.ok(!cfg.configured && !cfg.languageReady("en"));
process.env.ELEVENLABS_TTS_VOICE_ID_KN = "kn-voice"; process.env.ELEVENLABS_TTS_VOICE_ID_EN = "en-voice"; process.env.ELEVENLABS_TTS_VOICE_ID_HI = "hi-voice";
cfg = getTtsConfig();
assert.deepEqual(cfg.voices, { hi: "hi-voice", mr: "", en: "en-voice" });
assert.ok(cfg.configured && cfg.languageReady("en") && cfg.languageReady("hi") && !cfg.languageReady("mr"));
assert.ok(!cfg.languageReady("kn"), "kn never reaches ElevenLabs, even with a voice configured");
process.env.ELEVENLABS_TTS_VOICE_ID = "shared";
assert.equal(getTtsConfig().voices.mr, "shared", "the shared voice is the per-language fallback");
for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
Object.assign(process.env, saved);

// ---- 8. Bolna agent_data.language must be a registry code (rejected before any network call)
assert.rejects(placeBolnaCall("919000000000", { language: "ta", call_key: "x" }), /Unsupported call language/).then(() => console.log("language-check: ok"));

// ---- 9. English audio path: stored script -> the exact ElevenLabs request (no network; the confirmed-prescription flow is in confirm-check)
{
  const snapshot = { scripts: Object.fromEntries(LANGUAGE_CODES.map((l) => [l, { speech: scriptToSpeech(buildPatientScript(draft, patient, l, { spoken: true })) }])) };
  const speech = approvedSpeechText(snapshot, "en");
  assert.ok(speech.startsWith("Hello Asha."), "audio text is the stored en script");
  assert.equal(approvedSpeechText(snapshot, "kn"), "", "no kn script, so no kn audio");
  assert.deepEqual(ttsBody(speech, "eleven_v3", "en"), { text: speech, model_id: "eleven_v3", language_code: "en", voice_settings: { stability: 0.6, similarity_boost: 0.75, speed: 0.9 } });
  assert.equal(ttsBody(speech, "eleven_v3", "en", false).language_code, undefined);
  assert.equal(ttsBody("x", "m", "hi").language_code, "hi"); assert.equal(ttsBody("x", "m", "mr").language_code, "mr");
  assert.equal(ttsEndpoint("v/1"), "https://api.elevenlabs.io/v1/text-to-speech/v%2F1?output_format=mp3_44100_128");
}
