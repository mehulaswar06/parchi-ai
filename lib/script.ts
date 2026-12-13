import { numberToWords, ordinalMedicine, spokenDose, spokenMedicineName, spokenStrength } from "./spoken";
import type { DraftState, Language, Patient } from "./types";
import { parseSchedule, fmtFrac } from "./medicines/quantity";
import { frequencyByLabel, timingByLabel } from "./vocab";

/** Explicit slot pattern (1-0-1) in the patient's language, quantities unchanged. */
const SLOT_WORDS = { hi: { 3: ["सुबह", "दोपहर", "रात"], 4: ["सुबह", "दोपहर", "शाम", "रात"] }, mr: { 3: ["सकाळी", "दुपारी", "रात्री"], 4: ["सकाळी", "दुपारी", "संध्याकाळी", "रात्री"] } } as const;
function localSlots(label: string | null, lang: Language): string | null {
  const s = parseSchedule(label);
  if (s.kind !== "slots") return null;
  const names = SLOT_WORDS[lang][s.slots.length as 3 | 4];
  return s.slots.map((q, i) => `${names[i]} ${fmtFrac(q)}`).join(", ");
}

/**
 * Builds the patient-language instruction script ONLY from doctor-confirmed fields.
 * No indications, purposes or extra advice are added. Free-text the doctor typed is read verbatim.
 */
const T = {
  hi: {
    intro: (n: string, count: string, one: boolean) => `नमस्ते ${n} जी। आपके डॉक्टर ने आपके लिए ${one ? "एक दवा लिखी है" : `${count} दवाइयाँ लिखी हैं`}। कृपया ध्यान से सुनिए।`,
    days: (d: number, spoken = false) => `${spoken ? numberToWords(d, "hi") : d} दिन तक`,
    tablet: "गोली", tablets: "गोलियाँ", capsule: "कैप्सूल",
    advice: "डॉक्टर की सलाह, जैसी लिखी गई है:",
    followUp: (d: number, spoken = false) => `${spoken ? numberToWords(d, "hi") : d} दिन बाद दोबारा दिखाने आएँ।`,
    close: "कोई भी सवाल हो तो अपने डॉक्टर से पूछें।",
  },
  mr: {
    intro: (n: string, count: string, one: boolean) => `नमस्कार ${n}. तुमच्या डॉक्टरांनी तुमच्यासाठी ${one ? "एक औषध लिहिले आहे" : `${count} औषधे लिहिली आहेत`}. कृपया लक्षपूर्वक ऐका.`,
    days: (d: number, spoken = false) => `${spoken ? numberToWords(d, "mr") : d} दिवस`,
    tablet: "गोळी", tablets: "गोळ्या", capsule: "कॅप्सूल",
    advice: "डॉक्टरांचा सल्ला, जसा लिहिला आहे तसा:",
    followUp: (d: number, spoken = false) => `${spoken ? numberToWords(d, "mr") : d} दिवसांनी पुन्हा तपासणीसाठी या.`,
    close: "काही प्रश्न असल्यास तुमच्या डॉक्टरांना विचारा.",
  },
};

function localDose(dose: string, lang: Language): string {
  const t = T[lang];
  return dose
    .replace(/^½\s*tablet$/i, lang === "hi" ? "आधी गोली" : "अर्धी गोळी")
    .replace(/^(\d+)\s*tablets?$/i, (_, n) => `${n} ${n === "1" ? t.tablet : t.tablets}`)
    .replace(/^(\d+)\s*capsules?$/i, (_, n) => `${n} ${t.capsule}`);
}

export interface ScriptLine { kind: "intro" | "medicine" | "advice" | "followup" | "close"; text: string }

/**
 * Patient script from doctor-confirmed fields ONLY. Nothing is inferred or added.
 * `spoken: true` produces the audio version: numbers as words, units and catalog names in Devanagari.
 * Values are never changed, only how they are said. Advice is read exactly as the doctor confirmed it.
 */
export function buildPatientScript(d: DraftState, patient: Pick<Patient, "name">, lang: Language, opts: { spoken?: boolean } = {}): ScriptLine[] {
  const t = T[lang];
  const spoken = !!opts.spoken;
  // The patient's full name (the "(synthetic)" demo marker removed) and the number of confirmed medicines.
  const fullName = patient.name.replace(/\s*\(synthetic\)\s*/i, " ").replace(/\s+/g, " ").trim();
  const count = d.medicines.length;
  const lines: ScriptLine[] = [{ kind: "intro", text: t.intro(fullName, spoken ? numberToWords(count, lang) : String(count), count === 1) }];
  d.medicines.forEach((m, i) => {
    const freq = frequencyByLabel(m.frequency);
    const timing = timingByLabel(m.timing);
    const name = m.name ? (spoken ? spokenMedicineName(m.name, lang) : m.name) : "";
    const strength = m.strength ? (spoken ? spokenStrength(m.strength, lang) : m.strength) : null;
    const parts = [
      spoken ? `${ordinalMedicine(i, lang)}: ${name}${strength ? ` ${strength}` : ""}` : `${i + 1}. ${name}${strength ? ` ${strength}` : ""}`,
      m.dose ? (spoken ? spokenDose(m.dose, lang) : localDose(m.dose, lang)) : null,
      freq ? freq[lang] : localSlots(m.frequency, lang) ?? m.frequency,
      timing ? timing[lang] : m.timing,
      m.duration_days ? t.days(m.duration_days, spoken) : null,
    ].filter(Boolean);
    lines.push({ kind: "medicine", text: parts.join(", ") + (lang === "hi" ? "।" : ".") });
  });
  if (d.advice.length) lines.push({ kind: "advice", text: `${t.advice} ${d.advice.map((a) => a.trim()).filter(Boolean).join(" ")}` });
  if (d.follow_up_days) lines.push({ kind: "followup", text: t.followUp(d.follow_up_days, spoken) });
  lines.push({ kind: "close", text: t.close });
  return lines;
}

/** Single text block for TTS. A blank line between parts gives a clear pause after the greeting and each medicine. */
export const scriptToSpeech = (lines: ScriptLine[]) => lines.map((l) => l.text).join("\n\n");

export const FOLLOW_UP_PROMPT_HI = (name: string) =>
  `नमस्ते ${name} जी, यह Parchi की फ़ॉलो-अप जाँच है। आप अब कैसा महसूस कर रहे हैं? बेहतर महसूस हो रहा है तो 1 दबाएँ। डॉक्टर से मिलना ज़रूरी लगे तो 2 दबाएँ।`;
