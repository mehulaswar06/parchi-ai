import { z } from "zod";

/** The exact structured-draft contract. Everything that leaves the parser / AI route is validated against this. */
export const MedicineSchema = z.object({
  name: z.string().nullable(),
  strength: z.string().nullable(),
  dose: z.string().nullable(),
  frequency: z.string().nullable(),
  timing: z.string().nullable(),
  duration_days: z.number().int().positive().nullable(),
});

export const DraftSchema = z.object({
  diagnosis: z.string().nullable(),
  medicines: z.array(MedicineSchema),
  advice: z.array(z.string()),
  follow_up_days: z.number().int().positive().nullable(),
});

export type Medicine = z.infer<typeof MedicineSchema>;
export type Draft = z.infer<typeof DraftSchema>;

/** Fields that must be present before a doctor can confirm a medicine line. */
export const CRITICAL_FIELDS = ["name", "strength", "dose", "frequency", "duration_days"] as const;
export type MedField = keyof Medicine;
