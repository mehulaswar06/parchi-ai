/**
 * Reminder COMMUNICATION windows for the India demo. These are only the times a reminder is sent;
 * they are not prescribing recommendations and never change the doctor's dose, frequency or duration.
 * Every value is editable per schedule by the doctor (and later by the patient where permissible).
 */
export type SlotName = "morning" | "after_breakfast" | "afternoon" | "evening" | "night" | "bd_morning" | "bd_evening" | "tds_morning" | "tds_afternoon" | "tds_night";

export interface ReminderConfig {
  timeZone: string;
  windows: Record<"morning" | "afterBreakfast" | "afternoon" | "evening" | "night", string>;
  /** "Twice daily" with no dictated periods. NOT an every-12-hours interval. */
  twiceDaily: [string, string];
  /** "Three times daily" with no dictated periods. NOT an every-8-hours interval. */
  thriceDaily: [string, string, string];
  /** Reminders are prepared only this long after their scheduled time (late reminders are not sent). */
  dispatchGraceMinutes: number;
}

export const DEFAULT_REMINDER_CONFIG: ReminderConfig = {
  timeZone: "Asia/Kolkata",
  windows: { morning: "08:00", afterBreakfast: "09:00", afternoon: "14:00", evening: "19:00", night: "21:00" },
  twiceDaily: ["08:00", "20:00"],
  thriceDaily: ["08:00", "14:00", "20:00"],
  dispatchGraceMinutes: 120,
};
