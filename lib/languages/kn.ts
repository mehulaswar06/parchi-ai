import type { LangPack } from "./pack";

/*
 * NEEDS NATIVE-SPEAKER REVIEW BEFORE CLINICAL USE.
 * Every Kannada phrase, number word, unit, form word and medicine-name spelling below was written without review by a
 * Kannada speaker (or a clinician who reads Kannada). The structure is deterministic and tested, but the wording
 * (grammar, plural/sandhi forms, register, how a doctor would say it) must be checked before real patients hear it.
 * `needsNativeReview` is surfaced in the UI so a doctor sees it next to the script.
 */

const ONES = ["", "ಒಂದು", "ಎರಡು", "ಮೂರು", "ನಾಲ್ಕು", "ಐದು", "ಆರು", "ಏಳು", "ಎಂಟು", "ಒಂಬತ್ತು"];
const TEENS = ["ಹತ್ತು", "ಹನ್ನೊಂದು", "ಹನ್ನೆರಡು", "ಹದಿಮೂರು", "ಹದಿನಾಲ್ಕು", "ಹದಿನೈದು", "ಹದಿನಾರು", "ಹದಿನೇಳು", "ಹದಿನೆಂಟು", "ಹತ್ತೊಂಬತ್ತು"];
/** Tens stems: stem + "ತ್ತು" is the round ten; stem + "ತ್ತ" + unit-form joins a unit (ಇಪ್ಪ+ತ್ತ+ೊಂದು = ಇಪ್ಪತ್ತೊಂದು). */
const TENS_STEM = ["", "", "ಇಪ್ಪ", "ಮೂವ", "ನಲವ", "ಐವ", "ಅರವ", "ಎಪ್ಪ", "ಎಂಭ", "ತೊಂಬ"];
/** Unit forms that fuse onto "ತ್ತ" (sandhi) in 21-99. 3 and 4 do not change. */
const JOINED_ONES = ["", "ೊಂದು", "ೆರಡು", "ಮೂರು", "ನಾಲ್ಕು", "ೈದು", "ಾರು", "ೇಳು", "ೆಂಟು", "ೊಂಬತ್ತು"];
/** Hundred as a prefix of a following number (ನೂರ ಐವತ್ತು) vs. standing alone (ನೂರು). */
const HUNDREDS_BARE = ["", "ನೂರು", "ಇನ್ನೂರು", "ಮುನ್ನೂರು", "ನಾನೂರು", "ಐನೂರು", "ಆರುನೂರು", "ಏಳುನೂರು", "ಎಂಟುನೂರು", "ಒಂಬೈನೂರು"];
const HUNDREDS_JOINED = ["", "ನೂರ", "ಇನ್ನೂರ", "ಮುನ್ನೂರ", "ನಾನೂರ", "ಐನೂರ", "ಆರುನೂರ", "ಏಳುನೂರ", "ಎಂಟುನೂರ", "ಒಂಬೈನೂರ"];

function below100(n: number): string {
  if (n < 10) return ONES[n];
  if (n < 20) return TEENS[n - 10];
  const t = Math.floor(n / 10), u = n % 10;
  return u === 0 ? `${TENS_STEM[t]}ತ್ತು` : `${TENS_STEM[t]}ತ್ತ${JOINED_ONES[u]}`;
}

export const kn: LangPack = {
  code: "kn",
  name: "Kannada",
  nativeName: "ಕನ್ನಡ",
  locale: "kn-IN",
  ttsLanguageCode: "kn",
  voiceEnvSuffix: "KN",
  enabled: false,
  browserFallbackLocale: "hi-IN",
  needsNativeReview: true,
  numberWords(n) {
    const parts: string[] = [];
    const th = Math.floor(n / 1000), h = Math.floor((n % 1000) / 100), rest = n % 100;
    if (th) parts.push(`${below100(th)} ${rest || h ? "ಸಾವಿರದ" : "ಸಾವಿರ"}`);
    if (h) parts.push(rest ? HUNDREDS_JOINED[h] : HUNDREDS_BARE[h]);
    if (rest) parts.push(below100(rest));
    return parts.join(" ");
  },
  script: {
    intro: (n) => `ನಮಸ್ಕಾರ ${n}. ಇದು ಒಂದು ಮಾದರಿ ಡೆಮೊ ಸಂದೇಶ. ವೈದ್ಯರು ನಿಮಗಾಗಿ ಈ ಔಷಧಗಳನ್ನು ಬರೆದಿದ್ದಾರೆ.`,
    days: (n, c) => `${n} ${c === 1 ? "ದಿನದ" : "ದಿನಗಳ"} ಕಾಲ`,
    followUp: (n, c) => `${n} ${c === 1 ? "ದಿನದ" : "ದಿನಗಳ"} ನಂತರ ಮತ್ತೆ ತೋರಿಸಲು ಬನ್ನಿ.`,
    advice: "ವೈದ್ಯರ ಸಲಹೆ, ಬರೆದಿರುವಂತೆಯೇ:",
    close: "ಯಾವುದೇ ಪ್ರಶ್ನೆ ಇದ್ದರೆ ನಿಮ್ಮ ವೈದ್ಯರನ್ನು ಕೇಳಿ.",
    sentenceEnd: ".",
    halfTablet: "ಅರ್ಧ ಮಾತ್ರೆ",
    ordinals: ["ಮೊದಲ ಔಷಧ", "ಎರಡನೇ ಔಷಧ", "ಮೂರನೇ ಔಷಧ", "ನಾಲ್ಕನೇ ಔಷಧ", "ಐದನೇ ಔಷಧ"],
    ordinalFallback: (n) => `ಔಷಧ ${n}`,
    slots: { 3: ["ಬೆಳಿಗ್ಗೆ", "ಮಧ್ಯಾಹ್ನ", "ರಾತ್ರಿ"], 4: ["ಬೆಳಿಗ್ಗೆ", "ಮಧ್ಯಾಹ್ನ", "ಸಂಜೆ", "ರಾತ್ರಿ"] },
  },
  units: { mg: "ಮಿಲಿಗ್ರಾಂ", mcg: "ಮೈಕ್ರೋಗ್ರಾಂ", g: "ಗ್ರಾಂ", gm: "ಗ್ರಾಂ", ml: "ಮಿಲಿಲೀಟರ್" },
  forms: { tablet: ["ಮಾತ್ರೆ", "ಮಾತ್ರೆಗಳು"], capsule: ["ಕ್ಯಾಪ್ಸೂಲ್", "ಕ್ಯಾಪ್ಸೂಲ್"], sachet: ["ಪ್ಯಾಕೆಟ್", "ಪ್ಯಾಕೆಟ್"], teaspoon: ["ಚಮಚ", "ಚಮಚಗಳು"] },
  medicineNames: {
    paracetamol: "ಪ್ಯಾರಾಸಿಟಮಾಲ್", azithromycin: "ಅಜಿಥ್ರೊಮೈಸಿನ್", amoxicillin: "ಅಮೋಕ್ಸಿಸಿಲಿನ್", ibuprofen: "ಐಬುಪ್ರೊಫೇನ್",
    cetirizine: "ಸೆಟಿರಿಜಿನ್", pantoprazole: "ಪ್ಯಾಂಟೊಪ್ರಜೋಲ್", metformin: "ಮೆಟ್ಫಾರ್ಮಿನ್", amlodipine: "ಅಮ್ಲೋಡಿಪಿನ್", ors: "ಒ ಆರ್ ಎಸ್",
  },
  frequency: {
    BD: "ದಿನಕ್ಕೆ ಎರಡು ಬಾರಿ, ಬೆಳಿಗ್ಗೆ ಮತ್ತು ಸಂಜೆ", TDS: "ದಿನಕ್ಕೆ ಮೂರು ಬಾರಿ", QID: "ದಿನಕ್ಕೆ ನಾಲ್ಕು ಬಾರಿ", BD2: "ದಿನಕ್ಕೆ ಎರಡು ಬಾರಿ", OD: "ದಿನಕ್ಕೆ ಒಂದು ಬಾರಿ",
    OM: "ಬೆಳಿಗ್ಗೆ ಒಂದು ಬಾರಿ", Q6H: "ಪ್ರತಿ 6 ಗಂಟೆಗೊಮ್ಮೆ", Q8H: "ಪ್ರತಿ 8 ಗಂಟೆಗೊಮ್ಮೆ", Q12H: "ಪ್ರತಿ 12 ಗಂಟೆಗೊಮ್ಮೆ", HS: "ರಾತ್ರಿ ಮಲಗುವ ಮುನ್ನ", SOS: "ಅಗತ್ಯವಿದ್ದಾಗ ಮಾತ್ರ",
  },
  timing: { AF: "ಊಟದ ನಂತರ", BF: "ಊಟಕ್ಕೆ ಮೊದಲು", ES: "ಖಾಲಿ ಹೊಟ್ಟೆಯಲ್ಲಿ", WF: "ಊಟದ ಜೊತೆಗೆ" },
  whatsapp: { footer: "ಉತ್ತರಿಸಿ: 1 = ಔಷಧ ತೆಗೆದುಕೊಂಡೆ, 2 = ಸಹಾಯ ಬೇಕು, STOP = ಸಂದೇಶಗಳನ್ನು ನಿಲ್ಲಿಸಿ.", voiceCaption: "ಔಷಧ ತೆಗೆದುಕೊಳ್ಳುವ ವಿಧಾನವನ್ನು ಆಲಿಸಿ 🔊", languagePrompt: "ಬೇರೆ ಭಾಷೆಯಲ್ಲಿ ಕೇಳಲು ಆಯ್ಕೆಮಾಡಿ:" },
};
