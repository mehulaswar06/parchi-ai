import { pack, type Language } from "./languages";

/**
 * Speech helpers for patient audio. They only change how a confirmed value is SAID
 * (digits -> words, units and catalog names -> the patient's script); they never change the value.
 * Anything they don't recognise is passed through unchanged. All wording comes from the language registry (lib/languages).
 */

/** Integer 1–9999 to words; anything else is returned as digits (value never altered). */
export function numberToWords(n: number, lang: Language): string {
  if (!Number.isInteger(n) || n < 1 || n > 9999) return String(n);
  return pack(lang).numberWords(n);
}

type UnitKey = "mg" | "mcg" | "g" | "gm" | "ml";

/** "650 mg" -> "छह सौ पचास मिलीग्राम". Decimals and combinations ("400/325 mg") keep their digits. */
export function spokenStrength(s: string, lang: Language): string {
  const units = pack(lang).units;
  const m = /^(\d+)\s*(mg|mcg|gm|g|ml)$/i.exec(s.trim());
  if (!m) {
    const unit = /\b(mg|mcg|gm|g|ml)$/i.exec(s.trim());
    return unit ? s.trim().replace(/\s*(mg|mcg|gm|g|ml)$/i, ` ${units[unit[1].toLowerCase() as UnitKey]}`) : s;
  }
  return `${numberToWords(parseInt(m[1], 10), lang)} ${units[m[2].toLowerCase() as UnitKey]}`;
}

/** "1 tablet" -> "एक गोली", "½ tablet" -> "आधी गोली", "5 ml" -> "पाँच मिलीलीटर". Unknown text unchanged. */
export function spokenDose(dose: string, lang: Language): string {
  const p = pack(lang);
  const d = dose.trim();
  if (/^(½|1\/2|half)\s*tablet$/i.test(d)) return p.script.halfTablet;
  const form = /^(\d+)\s*(tablet|capsule|sachet|teaspoon)s?$/i.exec(d);
  if (form) {
    const n = parseInt(form[1], 10);
    const f = p.forms[form[2].toLowerCase() as keyof typeof p.forms];
    return `${numberToWords(n, lang)} ${n === 1 ? f[0] : f[1]}`;
  }
  const unit = /^(\d+)\s*(ml|mg)$/i.exec(d);
  if (unit) return `${numberToWords(parseInt(unit[1], 10), lang)} ${p.units[unit[2].toLowerCase() as UnitKey]}`;
  return d;
}

/** Spoken spellings for demo-catalog generic names (exact name match only; brands/unknown names stay as written). */
export function spokenMedicineName(name: string, lang: Language): string {
  const names = pack(lang).medicineNames;
  const key = name.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(names, key) ? names[key] : name;
}

export function ordinalMedicine(i: number, lang: Language): string {
  const s = pack(lang).script;
  return s.ordinals[i] ?? s.ordinalFallback(numberToWords(i + 1, lang));
}
