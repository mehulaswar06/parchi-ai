import type { SlipState } from "./slipTexture";

/**
 * One scroll position (p, 0..1) drives the whole story.
 * Today:  clinic → patient walks out → chemist → home, confused.
 * Rewind: back to the same minute in the clinic.
 * Parchi: doctor speaks, approves → chemist reads it right → patient understands at home.
 */
export const T = {
  clinic: 0,
  handover: 0.15,
  walk1: 0.18,
  chemist: 0.26,
  walk2: 0.42,
  home: 0.48,
  rewind: 0.62,
  parchi: 0.68,
  approve: 0.76,
  walk3: 0.8,
  chemist2: 0.83,
  walk4: 0.88,
  home2: 0.91,
} as const;

export const SCENES = [
  { id: "clinic", at: T.clinic, en: "Clinic" },
  { id: "patient", at: T.handover, en: "Patient" },
  { id: "chemist", at: T.chemist, en: "Chemist" },
  { id: "home", at: T.home, en: "Home" },
  { id: "rewind", at: T.rewind, en: "Rewind" },
  { id: "parchi", at: T.parchi, en: "With Parchi" },
] as const;

/** x of each room along the street */
export const ROOM = { clinic: 0, chemist: 9, home: 18 } as const;

export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const ramp = (p: number, a: number, b: number) => clamp01((p - a) / (b - a));
export const smooth = (t: number) => t * t * (3 - 2 * t);
/** 0 → 1 → 0 window with soft edges */
export const win = (p: number, a: number, b: number, e = 0.012) => ramp(p, a - e, a) * (1 - ramp(p, b, b + e));

export function slipState(p: number): SlipState {
  const parchi = p >= T.rewind + 0.03;
  return {
    write: parchi ? 1 : ramp(p, 0.06, 0.145),
    ghost: parchi ? 0 : ramp(p, 0.07, 0.09) * (1 - ramp(p, 0.15, 0.2)),
    flatten: parchi ? 0 : smooth(ramp(p, 0.18, 0.25)),
    guess: 0,
    clean: smooth(ramp(p, T.parchi + 0.01, T.parchi + 0.05)),
    approved: ramp(p, T.approve - 0.01, T.approve + 0.01),
  };
}

/** px of blur on the slip in the patient's hand: the writing literally goes out of focus */
export function slipBlur(p: number) {
  if (p >= T.rewind) return 4.5 * (1 - ramp(p, T.rewind, T.rewind + 0.04));
  return 4.5 * smooth(ramp(p, 0.165, 0.24));
}

type Key = { p: number; v: number[] };
export function track(keys: Key[], p: number) {
  if (p <= keys[0].p) return keys[0].v;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (p <= b.p) {
      const t = smooth(clamp01((p - a.p) / (b.p - a.p || 1)));
      return a.v.map((x, k) => x + (b.v[k] - x) * t);
    }
  }
  return keys[keys.length - 1].v;
}

/** camera focus x along the street */
const CAM: Key[] = [
  { p: 0, v: [ROOM.clinic] },
  { p: 0.16, v: [ROOM.clinic] },
  { p: 0.255, v: [ROOM.chemist] },
  { p: 0.42, v: [ROOM.chemist] },
  { p: 0.475, v: [ROOM.home] },
  { p: 0.625, v: [ROOM.home] },
  { p: 0.67, v: [ROOM.clinic] },
  { p: 0.8, v: [ROOM.clinic] },
  { p: 0.83, v: [ROOM.chemist] },
  { p: 0.88, v: [ROOM.chemist] },
  { p: 0.91, v: [ROOM.home] },
  { p: 1, v: [ROOM.home] },
];
export const cameraX = (p: number) => track(CAM, p)[0];

/** patient: x, z, rotY, sitting (0..1) */
const CLINIC_SEAT = [ROOM.clinic + 1.05, 0.55, -1.25, 1];
const CLINIC_DOOR = [ROOM.clinic + 3.2, 1.3, 1.57, 0];
const CHEMIST_SPOT = [ROOM.chemist + 0.7, 0.95, Math.PI * 0.82, 0];
const CHEMIST_OUT = [ROOM.chemist + 3.1, 1.3, 1.57, 0];
const HOME_SEAT = [ROOM.home + 0.55, 0.05, 0.25, 1];
const PATIENT: Key[] = [
  { p: 0, v: CLINIC_SEAT },
  { p: 0.155, v: CLINIC_SEAT },
  { p: 0.175, v: [ROOM.clinic + 1.6, 0.9, 1.57, 0] },
  { p: 0.205, v: CLINIC_DOOR },
  { p: 0.245, v: [ROOM.chemist - 1.6, 1.3, 1.57, 0] },
  { p: 0.265, v: CHEMIST_SPOT },
  { p: 0.415, v: CHEMIST_SPOT },
  { p: 0.44, v: CHEMIST_OUT },
  { p: 0.465, v: [ROOM.home - 1.2, 1.2, 1.57, 0] },
  { p: 0.485, v: HOME_SEAT },
  { p: 0.62, v: HOME_SEAT },
  // rewind: she walks the whole day backwards
  { p: 0.66, v: [ROOM.clinic + 1.6, 0.9, 1.57, 0] },
  { p: 0.675, v: CLINIC_SEAT },
  { p: 0.795, v: CLINIC_SEAT },
  { p: 0.81, v: CLINIC_DOOR },
  { p: 0.83, v: CHEMIST_SPOT },
  { p: 0.875, v: CHEMIST_SPOT },
  { p: 0.895, v: CHEMIST_OUT },
  { p: 0.91, v: HOME_SEAT },
  { p: 1, v: HOME_SEAT },
];
export const patientPose = (p: number) => track(PATIENT, p);
