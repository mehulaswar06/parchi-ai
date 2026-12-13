import "server-only";
import { getDataConfig, getRepositories } from "./server";

/**
 * Marks a prescription "needs attention" on the shared data (dashboard + Follow-ups list) when a patient asks for help
 * on a call, a reminder call, the inbound line or WhatsApp. Previously only the browser's call dialog set this, and only
 * while it stayed open, so most help requests never reached the dashboard. Opens one follow-up alert; never throws.
 */
export async function markNeedsAttention(prescriptionId: string | null | undefined): Promise<boolean> {
  if (!prescriptionId || getDataConfig().mode !== "postgres") return false;
  try {
    const r = await getRepositories().prescriptions.setFollowUp(prescriptionId, "attention");
    return r.ok;
  } catch (e) {
    console.warn(`[attention] could not mark prescription: ${(e as Error).name}`);
    return false;
  }
}
