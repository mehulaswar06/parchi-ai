import assert from "node:assert/strict";
import { generateDoses, type DoseMedicineInput } from "../lib/doses";
import { FREQUENCIES } from "../lib/vocab";

const label = (code: string) => FREQUENCIES.find((f) => f.code === code)!.label;
const med = (id: string, code: string | null, days: number | null): DoseMedicineInput => ({ id, name: id, frequency: code ? label(code) : null, duration_days: days });
// 2026-12-12 00:30 IST (= 2026-12-11T19:00Z): every slot of day 1 is still ahead.
const early = new Date("2026-12-11T19:00:00Z");
const ist = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 16);

let g = generateDoses([med("a", "OD", 3)], early);
assert.deepEqual(g.doses.map((d) => ist(d.scheduledAt)), ["2026-12-12T08:00", "2026-12-13T08:00", "2026-12-14T08:00"]);
g = generateDoses([med("a", "TDS", 2)], early);
assert.equal(g.doses.length, 6);
assert.deepEqual(g.doses.slice(0, 3).map((d) => ist(d.scheduledAt).slice(11)), ["08:00", "14:00", "21:00"]);
assert.equal(generateDoses([med("a", "BD", 5)], early).doses.length, 10);
assert.equal(generateDoses([med("a", "BD2", 5)], early).doses.length, 10);
assert.equal(generateDoses([med("a", "QID", 2)], early).doses.length, 8);
g = generateDoses([med("a", "HS", 4)], early);
assert.deepEqual([g.doses.length, ist(g.doses[0].scheduledAt).slice(11)], [4, "21:00"]);

// day-1 slots already passed are skipped (confirm at 15:00 IST on TDS: only night remains today)
const afternoon = new Date("2026-12-12T09:30:00Z");
g = generateDoses([med("a", "TDS", 2)], afternoon);
assert.equal(g.doses.length, 4);
assert.equal(ist(g.doses[0].scheduledAt), "2026-12-12T21:00");

// IST date rollover: 23:30 UTC on 12 Dec is already 13 Dec in IST
g = generateDoses([med("a", "OD", 1)], new Date("2026-12-12T23:30:00Z"));
assert.equal(ist(g.doses[0].scheduledAt), "2026-12-13T08:00");

// no invented doses: unknown/null/ambiguous frequency, SOS, missing duration
for (const f of [null, "whenever", "Twice a day maybe", ""]) {
  const r = generateDoses([{ id: "x", name: "X", frequency: f, duration_days: 5 }], early);
  assert.equal(r.doses.length, 0); assert.equal(r.flags[0].reason, "unparseable_frequency");
}
g = generateDoses([med("s", "SOS", 5)], early);
assert.deepEqual([g.doses.length, g.flags[0].reason], [0, "as_needed"]);
g = generateDoses([med("n", "OD", null), med("z", "OD", 0)], early);
assert.deepEqual([g.doses.length, g.flags.map((f) => f.reason)], [0, ["missing_duration", "missing_duration"]]);

// mixed: valid medicine still produces doses while the bad one is flagged
g = generateDoses([med("ok", "OD", 2), med("bad", null, 2)], early);
assert.deepEqual([g.doses.length, g.flags.length, g.flags[0].medicineId], [2, 1, "bad"]);
console.log("doses-check: ok");
