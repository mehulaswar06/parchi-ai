import { Baloo_2, Doto, Hind, Kalam } from "next/font/google";

/** Display voice: rounded, warm, one family for Devanagari and Latin; matches the clay-diorama world. */
export const signFace = Baloo_2({
  subsets: ["latin", "devanagari"],
  variable: "--nf-sign",
  display: "swap",
});

/** Reading voice: plain humanist sans, set for both scripts. */
export const textFace = Hind({
  subsets: ["latin", "devanagari"],
  weight: ["400", "500", "600", "700"],
  variable: "--nf-text",
  display: "swap",
});

/** Hand voice: what people say and think in the story, and anything handwritten. */
export const handFace = Kalam({
  subsets: ["latin", "devanagari"],
  weight: ["400", "700"],
  variable: "--nf-hand",
  display: "swap",
});

/** The OPD token board inside the clinic: an in-world LED object, nowhere else. */
export const ledFace = Doto({
  subsets: ["latin"],
  weight: ["800", "900"],
  variable: "--nf-led",
  display: "swap",
});
