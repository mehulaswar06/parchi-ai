import { z } from "zod";

/** `${prescriptionId}_r${revision}_${medicineId}` */
export const ScheduleIdSchema = z.string().regex(/^[a-z]{1,4}-[a-z0-9-]{3,48}_r\d{1,4}_[A-Za-z0-9_-]{1,48}$/);
