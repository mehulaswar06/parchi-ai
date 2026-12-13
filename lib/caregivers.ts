import { z } from "zod";
import { tail10 } from "./access/verify";

/** Pure caregiver model (no DB): validation shared by the doctor API and the doctor UI. */
export const MAX_CAREGIVERS = 5;
export const PatientIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

export const CaregiverInputSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(120),
  relationship: z.string().trim().min(1, "Relationship is required.").max(60),
  phone: z.string().trim().max(40).refine((v) => tail10(v).length === 10, "Enter a 10-digit mobile number."),
  /** The patient must agree to this person receiving their prescription. A caregiver cannot be registered without it. */
  consent: z.literal(true, { error: "The patient's consent is required." }),
});
export type CaregiverInput = z.infer<typeof CaregiverInputSchema>;

/** What the doctor sees. The full number is shown to the doctor who entered it; it never appears in activity events. */
export interface CaregiverView { id: string; name: string; relationship: string; phone: string; consent: boolean; createdAt: string }
