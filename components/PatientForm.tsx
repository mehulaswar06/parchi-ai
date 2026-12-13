"use client";

import { LANGUAGE_CODES, languageLabel } from "@/lib/languages";
import type { Language, Patient, Sex } from "@/lib/types";
import { Label } from "./ui";

export type PatientDraft = { id?: string; name: string; age: string; sex: Sex; language: Language; phone: string; communicationConsent: boolean };

export const emptyPatient = (): PatientDraft => ({ name: "", age: "", sex: "F", language: "hi", phone: "", communicationConsent: false });
export const toPatientDraft = (p: Patient): PatientDraft => ({ id: p.id, name: p.name, age: p.age?.toString() ?? "", sex: p.sex, language: p.language, phone: p.phone, communicationConsent: !!p.communicationConsent });

export function patientErrors(p: PatientDraft): Partial<Record<keyof PatientDraft, string>> {
  const e: Partial<Record<keyof PatientDraft, string>> = {};
  if (p.name.trim().length < 2) e.name = "Enter the patient's name (synthetic).";
  const age = Number(p.age);
  if (p.age === "" || !Number.isInteger(age) || age < 0 || age > 120) e.age = "Age must be 0–120.";
  if (p.phone && !/^\+?[\d\s-]{8,16}$/.test(p.phone)) e.phone = "Use digits only (synthetic number).";
  return e;
}

export function PatientForm({ value, onChange, showErrors }: { value: PatientDraft; onChange: (p: PatientDraft) => void; showErrors?: boolean }) {
  const errors = showErrors ? patientErrors(value) : {};
  const set = <K extends keyof PatientDraft>(k: K, v: PatientDraft[K]) => onChange({ ...value, [k]: v });
  return (
    <div className="grid grid-cols-2 gap-4">
      <label className="col-span-2">
        <Label>Name</Label>
        <input className={`field ${errors.name ? "field-missing" : ""}`} value={value.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Meena Yadav (Synthetic)" autoComplete="off" />
        {errors.name && <span className="mt-1 block text-xs text-red-600">{errors.name}</span>}
      </label>
      <label>
        <Label>Age</Label>
        <input className={`field ${errors.age ? "field-missing" : ""}`} inputMode="numeric" value={value.age} onChange={(e) => set("age", e.target.value.replace(/\D/g, "").slice(0, 3))} placeholder="Years" />
        {errors.age && <span className="mt-1 block text-xs text-red-600">{errors.age}</span>}
      </label>
      <fieldset>
        <Label>Sex</Label>
        <div className="grid grid-cols-3 gap-1 rounded-xl border border-line bg-white p-1">
          {(["F", "M", "Other"] as Sex[]).map((s) => (
            <button key={s} type="button" onClick={() => set("sex", s)} className={`rounded-lg py-1.5 text-sm font-medium ${value.sex === s ? "bg-teal-900 text-white" : "text-muted hover:bg-ivory-deep"}`} aria-pressed={value.sex === s}>
              {s === "F" ? "F" : s === "M" ? "M" : "Other"}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="col-span-2 sm:col-span-1">
        <Label>Preferred language</Label>
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-white p-1">
          {LANGUAGE_CODES.map((l) => (
            <button key={l} type="button" onClick={() => set("language", l)} className={`rounded-lg py-1.5 text-sm font-medium ${value.language === l ? "bg-teal-900 text-white" : "text-muted hover:bg-ivory-deep"}`} aria-pressed={value.language === l}>
              {languageLabel(l)}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="col-span-2 sm:col-span-1">
        <Label hint="optional · synthetic only">Phone</Label>
        <input className={`field ${errors.phone ? "field-missing" : ""}`} inputMode="tel" value={value.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+91 90000 00000" />
        {errors.phone && <span className="mt-1 block text-xs text-red-600">{errors.phone}</span>}
      </label>
      <label className="col-span-2 flex cursor-pointer items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-600" checked={value.communicationConsent} onChange={(e) => set("communicationConsent", e.target.checked)} />
        <span><span className="font-medium text-teal-950">Patient agrees to follow-up messages</span> <span className="text-muted">— recorded for later reminders; nothing is sent by this prototype.</span></span>
      </label>
    </div>
  );
}
