/**
 * Gives every existing patient a permanent call code (idempotent: existing codes are kept).
 * Covers patients in the calls/prescriptions tables and in the app's data store.
 *
 *   npx tsx --conditions=react-server --tsconfig tsconfig.json --env-file=.env.local scripts/backfill-patient-codes.ts
 *
 * Prints counts only, never codes.
 */
import { getDb } from "../lib/db/client";
import { patients } from "../lib/db/schema";
import { getOrCreatePatientCode, isPatientId } from "../lib/db/patientCodes";
import { getDataConfig, getRepositories } from "../lib/data/server";

async function main() {
  const ids = new Set((await getDb().select({ id: patients.id }).from(patients)).map((r) => r.id));
  let storeCount = 0;
  if (getDataConfig().mode === "postgres") {
    for (const p of await getRepositories().patients.list()) { ids.add(p.id); storeCount++; }
  }
  let ok = 0, skipped = 0;
  for (const id of ids) {
    if (!isPatientId(id)) { skipped++; continue; }
    await getOrCreatePatientCode(id);
    ok++;
  }
  console.log(`patient codes: ${ok} patients have a code (${storeCount} from the data store), ${skipped} skipped (invalid id)`);
}
void main().catch((e) => { console.error(`backfill failed: ${(e as Error).message}`); process.exitCode = 1; });
