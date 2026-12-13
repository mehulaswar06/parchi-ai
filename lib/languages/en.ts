import type { LangPack } from "./pack";

const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const below100 = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`);
const days = (c: number) => (c === 1 ? "day" : "days");

export const en: LangPack = {
  code: "en",
  name: "English",
  nativeName: "English",
  locale: "en-IN",
  ttsLanguageCode: "en",
  voiceEnvSuffix: "EN",
  enabled: true,
  numberWords(n) {
    const parts: string[] = [];
    const th = Math.floor(n / 1000), h = Math.floor((n % 1000) / 100), rest = n % 100;
    if (th) parts.push(`${below100(th)} thousand`);
    if (h) parts.push(`${ONES[h]} hundred`);
    if (rest) parts.push(`${th || h ? "and " : ""}${below100(rest)}`);
    return parts.join(" ");
  },
  script: {
    intro: (n) => `Hello ${n}. This is a sample demo message. Your doctor has written these medicines for you.`,
    days: (n, c) => `for ${n} ${days(c)}`,
    followUp: (n, c) => `Please come back for a check-up after ${n} ${days(c)}.`,
    advice: "Doctor's advice, exactly as written:",
    close: "If you have any questions, ask your doctor.",
    sentenceEnd: ".",
    halfTablet: "half a tablet",
    ordinals: ["First medicine", "Second medicine", "Third medicine", "Fourth medicine", "Fifth medicine"],
    ordinalFallback: (n) => `Medicine ${n}`,
    slots: { 3: ["morning", "afternoon", "night"], 4: ["morning", "afternoon", "evening", "night"] },
  },
  units: { mg: "milligrams", mcg: "micrograms", g: "grams", gm: "grams", ml: "millilitres" },
  forms: { tablet: ["tablet", "tablets"], capsule: ["capsule", "capsules"], sachet: ["sachet", "sachets"], teaspoon: ["teaspoon", "teaspoons"] },
  medicineNames: { ors: "O R S" }, // other English names are read as written; "ORS" is spelled out so TTS does not say "orss"
  frequency: {
    BD: "twice a day, morning and evening", TDS: "three times a day", QID: "four times a day", BD2: "twice a day", OD: "once a day",
    OM: "once in the morning", Q6H: "every 6 hours", Q8H: "every 8 hours", Q12H: "every 12 hours", HS: "at night, at bedtime", SOS: "only when needed",
  },
  timing: { AF: "after food", BF: "before food", ES: "on an empty stomach", WF: "with food" },
  whatsapp: { footer: "Reply: 1 = taken, 2 = need help, STOP = stop messages.", voiceCaption: "Listen to how to take your medicine 🔊", languagePrompt: "Choose a language to hear it again:" },
};
