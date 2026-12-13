import { pack, type Language } from "./languages";
import { numberToWords, ordinalMedicine, spokenDose, spokenMedicineName, spokenStrength } from "./spoken";
import type { DraftState, Patient } from "./types";
import { parseSchedule, fmtFrac } from "./medicines/quantity";
import { frequencyByLabel, timingByLabel } from "./vocab";

/** Explicit slot pattern (1-0-1) in the patient's language, quantities unchanged. */
function localSlots(label: string | null, lang: Language): string | null {
  const s = parseSchedule(label);
  if (s.kind !== "slots") return null;
  const names = pack(lang).script.slots[s.slots.length as 3 | 4];
  if (!names) return null;
  return s.slots.map((q, i) => `${names[i]} ${fmtFrac(q)}`).join(", ");
}

/** Written-script dose words ("1 tablet" -> the patient language); digits are kept. */
function localDose(dose: string, lang: Language): string {
  const p = pack(lang);
  return dose
    .replace(/^½\s*tablet$/i, p.script.halfTablet)
    .replace(/^(\d+)\s*tablets?$/i, (_, n) => `${n} ${p.forms.tablet[n === "1" ? 0 : 1]}`)
    .replace(/^(\d+)\s*capsules?$/i, (_, n) => `${n} ${p.forms.capsule[n === "1" ? 0 : 1]}`);
}

export interface ScriptLine { kind: "intro" | "medicine" | "advice" | "followup" | "close"; text: string }

/**
 * Patient script from doctor-confirmed fields ONLY. Nothing is inferred or added.
 * `spoken: true` produces the audio version: numbers as words, units and catalog names in the patient's script.
 * All wording comes from the language registry (lib/languages): this file has no per-language text.
 * Values are never changed, only how they are said. Advice is read exactly as the doctor confirmed it.
 */
export function buildPatientScript(d: DraftState, patient: Pick<Patient, "name">, lang: Language, opts: { spoken?: boolean } = {}): ScriptLine[] {
  const p = pack(lang);
  const t = p.script;
  const spoken = !!opts.spoken;
  const lines: ScriptLine[] = [{ kind: "intro", text: t.intro(patient.name.replace(/\s*\(synthetic\)\s*/i, " ").trim().split(" ")[0]) }];
  d.medicines.forEach((m, i) => {
    const freq = frequencyByLabel(m.frequency);
    const timing = timingByLabel(m.timing);
    const name = m.name ? (spoken ? spokenMedicineName(m.name, lang) : m.name) : "";
    const strength = m.strength ? (spoken ? spokenStrength(m.strength, lang) : m.strength) : null;
    const parts = [
      spoken ? `${ordinalMedicine(i, lang)}: ${name}${strength ? ` ${strength}` : ""}` : `${i + 1}. ${name}${strength ? ` ${strength}` : ""}`,
      m.dose ? (spoken ? spokenDose(m.dose, lang) : localDose(m.dose, lang)) : null,
      freq ? p.frequency[freq.code] : localSlots(m.frequency, lang) ?? m.frequency,
      timing ? p.timing[timing.code] : m.timing,
      m.duration_days ? t.days(spoken ? numberToWords(m.duration_days, lang) : String(m.duration_days), m.duration_days) : null,
    ].filter(Boolean);
    lines.push({ kind: "medicine", text: parts.join(", ") + t.sentenceEnd });
  });
  if (d.advice.length) lines.push({ kind: "advice", text: `${t.advice} ${d.advice.map((a) => a.trim()).filter(Boolean).join(" ")}` });
  if (d.follow_up_days) lines.push({ kind: "followup", text: t.followUp(spoken ? numberToWords(d.follow_up_days, lang) : String(d.follow_up_days), d.follow_up_days) });
  lines.push({ kind: "close", text: t.close });
  return lines;
}

/** Single text block for TTS. */
export const scriptToSpeech = (lines: ScriptLine[]) => lines.map((l) => l.text).join("\n");

export const FOLLOW_UP_PROMPT_HI = (name: string) =>
  `नमस्ते ${name} जी, यह Parchi की नमूना फ़ॉलो-अप जाँच है। आप अब कैसा महसूस कर रहे हैं? बेहतर महसूस हो रहा है तो 1 दबाएँ। डॉक्टर से मिलना ज़रूरी लगे तो 2 दबाएँ।`;
