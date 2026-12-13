/**
 * Round 3 · smart updates — add/remove a medicine by voice (parchi-ai-pve) and the consolidated clarification panel (parchi-ai-mq3).
 * Offline and deterministic:  npm run test:medicine-edit
 */
import assert from "node:assert/strict";
import { parseTranscript } from "../lib/parser";
import { parseMedicineEdit } from "../lib/edit/medicineEdit";
import { applyEditOperations, previewEditOperations } from "../lib/edit/operations";
import { clarifiedIssueKeys, collectClarifications, resolveClarification } from "../lib/edit/clarifications";
import { calculateQuantity } from "../lib/medicines/quantity";
import { blockers, validateDraft } from "../lib/validate";
import type { DraftState } from "../lib/types";

let n = 0;
const ok = (l: string) => { n++; console.log(`  ok ${String(n).padStart(2)}  ${l}`); };
const TWO = "Paracetamol 650 mg ek tablet din mein do baar, do din tak. Cetirizine 10 mg ek goli raat ko, paanch din.";
const rxOf = (draft: DraftState) => ({ draft, unplaced: [] as string[], acknowledged: [] as string[], parser: "deterministic" as const });
const need = <T,>(x: T | null | undefined): T => { assert.ok(x); return x as T; };
const qty = (m: DraftState["medicines"][number]) => { const q = calculateQuantity(m); return q.status === "calculated" ? q.expression : q.message; };

// ---- pve: ADD
{
  const d = parseTranscript(TWO).draft;
  const before = structuredClone(d);
  const p = need(parseMedicineEdit("Ek aur medicine add karo, Dolo 650", d, { newId: () => "dolo1" }));
  assert.ok(p.ok && p.kind === "add");
  if (!p.ok) throw new Error();
  const [pv] = previewEditOperations(d, [p.operation]);
  assert.equal(pv.status, "ok");
  assert.equal(pv.requiresConfirmation, false);
  const r = applyEditOperations(d, [p.operation]);
  assert.deepEqual(d, before, "input never mutated");
  assert.equal(r.draft.medicines.length, 3);
  assert.deepEqual(r.draft.medicines.slice(0, 2), before.medicines, "original medicines byte-identical (quantities untouched)");
  const added = r.draft.medicines[2];
  assert.equal(added.id, "dolo1");
  assert.ok(!before.medicines.some((m) => m.id === added.id), "new stable id");
  assert.equal(added.name, "Dolo 650");
  assert.equal(added.catalogId, "paracetamol", "registry matched");
  assert.equal(added.nameVerified, false);
  assert.equal(added.dosageFormSource, "verified_catalogue_inference");
  assert.ok(r.blockers.some((b) => b.medId === "dolo1" && b.key.endsWith("-match-confirm")), "needs doctor confirmation like any dictated medicine");
  assert.ok(r.blockers.some((b) => b.medId === "dolo1" && b.field === "frequency"), "its own missing fields are blockers");
  ok("ADD 'Ek aur medicine add karo, Dolo 650': new registry-matched row, originals unchanged, needs confirmation");

  // a medicine named + fully dictated: own quantity, still unconfirmed
  const full = need(parseMedicineEdit("Add Amoxicillin 500 mg ek capsule teen baar saat din", d));
  assert.ok(full.ok);
  if (!full.ok) throw new Error();
  const a = applyEditOperations(d, [full.operation]).draft.medicines[2];
  assert.equal(qty(a), "1 capsule × 3 times/day × 7 days = 21 capsules");
  assert.equal(qty(applyEditOperations(d, [full.operation]).draft.medicines[0]), qty(before.medicines[0]));
  ok("added line has its own quantity; existing quantities unchanged");

  // adding a duplicate of an existing medicine adds a row (never replaces) and validation flags the duplicate ingredient
  const dup = need(parseMedicineEdit("Ek aur medicine add karo, Paracetamol 500 mg", d));
  assert.ok(dup.ok);
  if (!dup.ok) throw new Error();
  const rd = applyEditOperations(d, [dup.operation]);
  assert.equal(rd.draft.medicines.length, 3);
  assert.equal(rd.draft.medicines[0].strength, "650 mg");
  assert.ok(rd.blockers.some((b) => b.key.startsWith("dup-")), "duplicate ingredient surfaced as a blocker");
  ok("ADD never replaces an existing medicine of the same ingredient");

  const none = need(parseMedicineEdit("Ek aur medicine add karo", d));
  assert.ok(!none.ok);
  assert.equal(parseMedicineEdit("Din mein do baar nahi, teen baar", d), null, "ordinary corrections are not add/remove");
  ok("add with no medicine asks; ordinary corrections fall through");
}

// ---- pve: REMOVE
{
  const d = parseTranscript(TWO).draft;
  const [pcm, cet] = d.medicines;
  const before = structuredClone(d);
  const p = need(parseMedicineEdit("Paracetamol hata do", d));
  assert.ok(p.ok && p.kind === "remove");
  if (!p.ok) throw new Error();
  assert.equal(p.operation.targetMedicineId, pcm.id, "targets by stable id");
  const [pv] = previewEditOperations(d, [p.operation]);
  assert.equal(pv.status, "ok");
  assert.equal(pv.requiresConfirmation, true);
  assert.equal(pv.medName, "Paracetamol");
  assert.equal(qty(cet), "1 tablet × 1 time/day × 5 days = 5 tablets");

  const unconfirmed = applyEditOperations(d, [p.operation]);
  assert.equal(unconfirmed.previews[0].status, "rejected");
  assert.deepEqual(unconfirmed.draft, before, "unconfirmed removal changes nothing");

  const confirmed = applyEditOperations(d, [{ ...p.operation, confirmed: true }]);
  assert.deepEqual(confirmed.draft.medicines, [before.medicines[1]], "only the targeted line is gone; the other is byte-identical");
  assert.equal(qty(confirmed.draft.medicines[0]), qty(before.medicines[1]), "unrelated quantity unchanged");
  assert.deepEqual(d, before, "input never mutated");
  ok("REMOVE 'Paracetamol hata do' previews, requires explicit confirmation, removes only that id");

  assert.ok(!need(parseMedicineEdit("hata do", d)).ok, "no medicine named: asked, not guessed");
  assert.ok(!need(parseMedicineEdit("Dolo hata do", d)).ok, "medicine not in draft");
  assert.ok(!need(parseMedicineEdit("Paracetamol hata do aur Dolo 650 add karo", d)).ok, "two changes at once are refused");
  const twice = parseTranscript("Paracetamol 650 mg ek tablet do baar do din. Paracetamol 500 mg ek tablet teen baar do din.").draft;
  assert.ok(!need(parseMedicineEdit("Paracetamol hata do", twice)).ok, "ambiguous target is asked, not guessed");
  ok("remove refuses unnamed / unknown / ambiguous / compound requests");
}

// ---- mq3: consolidated clarification panel
{
  const d = parseTranscript("Paracetamol. Amoxicillin dawai. Cetirizine 10 mg ek goli raat ko, paanch din.").draft;
  const rx = rxOf(d);
  const groups = collectClarifications(rx);
  const names = groups.map((g) => g.medName);
  assert.ok(names.includes("Paracetamol") && names.includes("Amoxicillin"), "every incomplete medicine appears together");
  const pcm = need(groups.find((g) => g.medName === "Paracetamol"));
  const fields = pcm.items.map((i) => i.field);
  for (const f of ["name", "dosageForm", "strength", "dose", "frequency", "duration_days"]) assert.ok(fields.includes(f as never), `missing ${f} is asked`);
  for (const it of pcm.items) {
    assert.ok(it.label && it.provenance && it.message, "label, provenance and message present");
    assert.ok(it.choices !== undefined && it.manual, "choices and a manual path exist");
  }
  const form = need(pcm.items.find((i) => i.field === "dosageForm"));
  assert.equal(form.current, null, "generic name alone: form stays unresolved (never assumed tablet)");
  assert.ok(form.provenance.includes("generic"), "provenance says why");
  assert.equal(need(pcm.items.find((i) => i.field === "dose")).choices.length, 0, "no tablet dose presets while the form is unknown");
  assert.equal(groups.flatMap((g) => g.items).length, new Set(groups.flatMap((g) => g.items.map((i) => i.key))).size, "no duplicate questions");
  ok("missing details appear together, grouped by medicine, with label/value/choices/provenance; generic is not tablet");

  // resolving removes exactly that question and updates the draft + quantity at once, without regenerating anything
  const d2 = resolveClarification(resolveClarification(resolveClarification(d, pcm.medId, "dosageForm", "tablet"), pcm.medId, "dose", "1 tablet"), pcm.medId, "frequency", "Twice a day (BD)");
  const d3 = resolveClarification(d2, pcm.medId, "duration_days", "3");
  const m3 = need(d3.medicines.find((m) => m.id === pcm.medId));
  assert.equal(m3.dosageForm, "tablet");
  assert.equal(m3.dosageFormSource, "doctor_selected");
  assert.equal(qty(m3), "1 tablet × 2 times/day × 3 days = 6 tablets");
  const after = collectClarifications(rxOf(d3));
  const left = after.find((g) => g.medId === pcm.medId)?.items.map((i) => i.field) ?? [];
  assert.ok(!left.includes("dosageForm") && !left.includes("dose") && !left.includes("frequency") && !left.includes("duration_days"), "resolved questions are gone");
  assert.ok(left.includes("name") && left.includes("strength"), "unresolved ones remain");
  assert.deepEqual(d3.medicines.find((m) => m.name === "Cetirizine"), d.medicines.find((m) => m.name === "Cetirizine"), "other medicines untouched");
  ok("resolving a field updates draft + quantity and removes only that question");

  // identity choices reuse the catalogue helpers
  const idItem = need(pcm.items.find((i) => i.field === "name"));
  const confirm = need(idItem.choices.find((c) => c.value.startsWith("match:")));
  const d4 = resolveClarification(d3, pcm.medId, "name", confirm.value);
  assert.ok(!collectClarifications(rxOf(d4)).some((g) => g.medId === pcm.medId && g.items.some((i) => i.field === "name")), "confirming the match removes the identity question");
  ok("identity question resolves via the catalogue match choice");

  // already established by dictation or a verified product: no redundant question
  const known = parseTranscript("Paracetamol 650 mg ek goli din mein do baar, do din tak. Dolo 650 ek tablet din mein teen baar paanch din.").draft;
  const kg = collectClarifications(rxOf(known));
  assert.ok(!kg.flatMap((g) => g.items).some((i) => i.field === "dosageForm"), "'ek goli'/tablet dictated: form is never asked");
  const verified = parseTranscript("Dolo 650 din mein do baar paanch din.").draft;
  assert.equal(verified.medicines[0].dosageFormSource, "verified_catalogue_inference");
  assert.ok(!collectClarifications(rxOf(verified)).flatMap((g) => g.items).some((i) => i.field === "dosageForm"), "verified product documents the form: not asked");
  ok("no redundant question when the form is dictated or documented by a verified product");

  // panel covers exactly the per-medicine blockers; whatever it does not cover stays in the generic list
  const issues = validateDraft(rx);
  const covered = clarifiedIssueKeys(groups);
  const uncovered = blockers(issues).filter((b) => !covered.has(b.key));
  assert.ok(uncovered.every((b) => !b.medId || !b.field || !["name", "dosageForm", "strength", "dose", "frequency", "duration_days"].includes(b.field)), "all per-medicine required fields are in the panel");
  ok("panel reuses validation blockers (nothing required is hidden)");

  // an added medicine shows up in the panel immediately
  const add = need(parseMedicineEdit("Ek aur medicine add karo, Dolo 650", d));
  assert.ok(add.ok);
  if (!add.ok) throw new Error();
  const withAdd = applyEditOperations(d, [add.operation], { newId: () => "x" }).draft;
  assert.ok(collectClarifications(rxOf(withAdd)).some((g) => g.medName === "Dolo 650"));
  ok("an added medicine's open questions join the panel");
}

console.log(`\n${n} checks passed`);
