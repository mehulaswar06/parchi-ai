import type { Language } from "./types";

/**
 * Speech helpers for patient audio. They only change how a confirmed value is SAID
 * (digits -> words, units and catalog names -> Devanagari); they never change the value.
 * Anything they don't recognise is passed through unchanged.
 */

const HI_1_99 = "एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पंचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे".split(" ");
const MR_1_99 = "एक दोन तीन चार पाच सहा सात आठ नऊ दहा अकरा बारा तेरा चौदा पंधरा सोळा सतरा अठरा एकोणीस वीस एकवीस बावीस तेवीस चोवीस पंचवीस सव्वीस सत्तावीस अठ्ठावीस एकोणतीस तीस एकतीस बत्तीस तेहतीस चौतीस पस्तीस छत्तीस सदतीस अडतीस एकोणचाळीस चाळीस एक्केचाळीस बेचाळीस त्रेचाळीस चव्वेचाळीस पंचेचाळीस सेहेचाळीस सत्तेचाळीस अठ्ठेचाळीस एकोणपन्नास पन्नास एक्कावन्न बावन्न त्रेपन्न चौपन्न पंचावन्न छप्पन्न सत्तावन्न अठ्ठावन्न एकोणसाठ साठ एकसष्ट बासष्ट त्रेसष्ट चौसष्ट पासष्ट सहासष्ट सदुसष्ट अडुसष्ट एकोणसत्तर सत्तर एकाहत्तर बाहत्तर त्र्याहत्तर चौऱ्याहत्तर पंच्याहत्तर शहात्तर सत्याहत्तर अठ्ठ्याहत्तर एकोणऐंशी ऐंशी एक्याऐंशी ब्याऐंशी त्र्याऐंशी चौऱ्याऐंशी पंच्याऐंशी शहाऐंशी सत्त्याऐंशी अठ्ठ्याऐंशी एकोणनव्वद नव्वद एक्क्याण्णव ब्याण्णव त्र्याण्णव चौऱ्याण्णव पंचाण्णव शहाण्णव सत्त्याण्णव अठ्ठ्याण्णव नव्व्याण्णव".split(" ");
const MR_HUNDREDS = ["", "शंभर", "दोनशे", "तीनशे", "चारशे", "पाचशे", "सहाशे", "सातशे", "आठशे", "नऊशे"];

/** Integer 1–9999 to words; anything else is returned as digits (value never altered). */
export function numberToWords(n: number, lang: Language): string {
  if (!Number.isInteger(n) || n < 1 || n > 9999) return String(n);
  const small = lang === "hi" ? HI_1_99 : MR_1_99;
  const parts: string[] = [];
  const th = Math.floor(n / 1000), h = Math.floor((n % 1000) / 100), rest = n % 100;
  if (th) parts.push(`${small[th - 1]} ${lang === "hi" ? "हज़ार" : "हजार"}`);
  if (h) parts.push(lang === "hi" ? `${small[h - 1]} सौ` : MR_HUNDREDS[h]);
  if (rest) parts.push(small[rest - 1]);
  return parts.join(" ");
}

const UNITS: Record<string, { hi: string; mr: string }> = {
  mg: { hi: "मिलीग्राम", mr: "मिलीग्रॅम" },
  mcg: { hi: "माइक्रोग्राम", mr: "मायक्रोग्रॅम" },
  g: { hi: "ग्राम", mr: "ग्रॅम" },
  gm: { hi: "ग्राम", mr: "ग्रॅम" },
  ml: { hi: "मिलीलीटर", mr: "मिलीलिटर" },
};

/** "650 mg" -> "छह सौ पचास मिलीग्राम". Decimals and combinations ("400/325 mg") keep their digits. */
export function spokenStrength(s: string, lang: Language): string {
  const m = /^(\d+)\s*(mg|mcg|gm|g|ml)$/i.exec(s.trim());
  if (!m) {
    const unit = /\b(mg|mcg|gm|g|ml)$/i.exec(s.trim());
    return unit ? s.trim().replace(/\s*(mg|mcg|gm|g|ml)$/i, ` ${UNITS[unit[1].toLowerCase()][lang]}`) : s;
  }
  return `${numberToWords(parseInt(m[1], 10), lang)} ${UNITS[m[2].toLowerCase()][lang]}`;
}

const DOSE_FORMS: Record<string, { hi: [string, string]; mr: [string, string] }> = {
  tablet: { hi: ["गोली", "गोलियाँ"], mr: ["गोळी", "गोळ्या"] },
  capsule: { hi: ["कैप्सूल", "कैप्सूल"], mr: ["कॅप्सूल", "कॅप्सूल"] },
  sachet: { hi: ["पैकेट", "पैकेट"], mr: ["पाकीट", "पाकिटे"] },
  teaspoon: { hi: ["चम्मच", "चम्मच"], mr: ["चमचा", "चमचे"] },
};

/** "1 tablet" -> "एक गोली", "½ tablet" -> "आधी गोली", "5 ml" -> "पाँच मिलीलीटर". Unknown text unchanged. */
export function spokenDose(dose: string, lang: Language): string {
  const d = dose.trim();
  if (/^(½|1\/2|half)\s*tablet$/i.test(d)) return lang === "hi" ? "आधी गोली" : "अर्धी गोळी";
  const form = /^(\d+)\s*(tablet|capsule|sachet|teaspoon)s?$/i.exec(d);
  if (form) {
    const n = parseInt(form[1], 10);
    const f = DOSE_FORMS[form[2].toLowerCase()][lang];
    return `${numberToWords(n, lang)} ${n === 1 ? f[0] : f[1]}`;
  }
  const unit = /^(\d+)\s*(ml|mg)$/i.exec(d);
  if (unit) return `${numberToWords(parseInt(unit[1], 10), lang)} ${UNITS[unit[2].toLowerCase()][lang]}`;
  return d;
}

/** Devanagari spellings for demo-catalog generic names (exact name match only; brands/unknown names stay as written). */
const NAMES: Record<string, { hi: string; mr: string }> = {
  paracetamol: { hi: "पैरासिटामोल", mr: "पॅरासिटामॉल" },
  azithromycin: { hi: "एज़िथ्रोमाइसिन", mr: "अ‍ॅझिथ्रोमायसिन" },
  amoxicillin: { hi: "एमोक्सिसिलिन", mr: "अमॉक्सिसिलिन" },
  ibuprofen: { hi: "आइबुप्रोफ़ेन", mr: "आयबुप्रोफेन" },
  cetirizine: { hi: "सेटिरिज़िन", mr: "सेटिरिझिन" },
  pantoprazole: { hi: "पैंटोप्राज़ोल", mr: "पँटोप्राझोल" },
  metformin: { hi: "मेटफ़ॉर्मिन", mr: "मेटफॉर्मिन" },
  amlodipine: { hi: "एम्लोडिपिन", mr: "अम्लोडिपिन" },
  ors: { hi: "ओ आर एस", mr: "ओ आर एस" },
};
export function spokenMedicineName(name: string, lang: Language): string {
  return NAMES[name.trim().toLowerCase()]?.[lang] ?? name;
}

export function ordinalMedicine(i: number, lang: Language): string {
  const hi = ["पहली दवा", "दूसरी दवा", "तीसरी दवा", "चौथी दवा", "पाँचवीं दवा"];
  const mr = ["पहिले औषध", "दुसरे औषध", "तिसरे औषध", "चौथे औषध", "पाचवे औषध"];
  return (lang === "hi" ? hi : mr)[i] ?? `${lang === "hi" ? "दवा" : "औषध"} ${numberToWords(i + 1, lang)}`;
}
