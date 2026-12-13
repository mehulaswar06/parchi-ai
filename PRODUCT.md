# Parchi product context

<!-- impeccable:product-schema 1 -->

## Platform

web

Responsive Next.js web app. Doctors use it on whatever device is to hand, so phone and desktop must both support the full workflow (see Operating Context).

## Users

- **Primary: the prescribing doctor.** Public-sector OPD doctors (PHC, CHC, district hospital, often 80–150 patients a day) and private clinic doctors are equally important audiences. The doctor's job is to record a prescription quickly by speaking in Hindi, Marathi, English or a mix, check the AI's draft, and approve it without slowing the queue.
- **Secondary: the patient.** The patient may not read English, or may read very little at all, and may have only a basic phone. Their job is to understand how much medicine to take, when, and for how long, and to ask for help or a repeat within the approved instructions.

## Purpose

Parchi helps a busy doctor dictate in Hindi, Marathi, English, or a mix, turn that dictation into a structured prescription draft, resolve missing or ambiguous details, and explicitly approve the result. A patient should receive understandable instructions through print, audio, WhatsApp, or an ordinary telephone call. The doctor remains responsible for every medical decision.

Success means the doctor spends no more time than handwriting, nothing reaches the patient that the doctor did not approve, and the patient leaves able to follow the instructions.

## Positioning

Voice in, voice out: the doctor shouldn't have to type, and the patient shouldn't have to read. Parchi turns mixed-language Indian OPD dictation into a prescription the doctor must approve, then gives the patient that approved revision in their own language, including by an ordinary phone call. Every safety rail exists to keep the doctor in control: blockers for missing fields, no silent medicine substitution, revisions that need confirming again.

## Operating Context

- **Stage:** heading toward a supervised pilot with real doctors. Design and product decisions should hold up in a real OPD, not just a demo. Until a pilot is properly approved, all demo and test data stays synthetic.
- **Devices:** mixed. A doctor might use their own phone between patients one minute and a shared OPD desktop the next. Neither is secondary.
- **Setting:** busy, noisy outpatient rooms. The doctor works in short bursts, a patient is in front of them, and they are often interrupted.
- **Patient channels:** printed A5 PDF, Hindi/Marathi audio, WhatsApp, Twilio outbound calls and reminders, and the Parchi Suno inbound PIN-verified call line on basic phones.

## Core journey

1. Select or create a patient and capture the required recording/contact consent.
2. Dictate or type the encounter. Show the captured text and a proposed structured draft.
3. Flag unplaced content, unknown medicines, missing dose/form/frequency/duration, and unsafe ambiguity. Permit previewed voice or text corrections.
4. Doctor reviews and confirms a versioned prescription. Editing a confirmed prescription reopens it, preserves the old revision, invalidates stale outputs and future reminders, and requires reconfirmation.
5. Generate the PDF and Hindi/Marathi patient instructions from the latest approved revision only.
6. With patient consent and a suitable number, send approved instructions through WhatsApp or place a phone call. Record delivery/access and explicit patient responses for the doctor.

## Capabilities and Constraints

- Parchi is a documentation aid. It does not diagnose, choose medicines or prescribe. AI may draft or propose edits, but it cannot silently change a medicine or resolve an ambiguity.
- Doctor review and explicit confirmation is the gate. Every patient-facing output comes from the latest approved revision only.
- Patient contact needs consent and a current approved revision. A connected call or played message does not count as a dose taken. Unknown or no-response is shown separately from taken and not-taken.
- No full conversational call recordings or transcripts are stored. The ordinary dictation transcript is a separate workflow.
- Postgres/Neon is the canonical backend, with browser-local mode as a demo fallback. Providers: ElevenLabs (speech-to-text, TTS, conversational telephony), Gemini (extraction and corrections), Twilio (calls, WhatsApp).
- Live provider behaviour is tracked separately from code that merely exists. See PROGRESS.md and INTEGRATIONS.md.

## Round 3 focus

- Make existing Twilio telephone calls genuinely two-way using ElevenLabs conversational telephony. The patient should hear the approved instructions, ask for repetition or clarification within the approved scope, and request help or a callback. Keep the existing telephone entry point and relevant IVR safeguards.
- A call must not turn conversation into medical advice, invent a treatment, or change a prescription. Record only bounded structured outcomes and short concern summaries needed for follow-up; do not keep full call audio or transcripts.
- Do not build a separate chatbot. The conversational feature belongs inside the phone experience.
- WhatsApp sending is reported working through the existing Twilio path. Meta utility templates are still pending approval/setup. Distinguish sandbox success from production delivery.
- Give doctors a patient activity view with calls, access, assistance, and adherence. Show unknown/no-response distinctly from taken or not-taken.

## Brand Commitments

- Name: **Parchi**. Existing tagline: *Bolkar likho. Samajhkar lo.* Existing line: "The doctor shouldn't have to type. The patient shouldn't have to read."
- Hindi/Marathi phrasing appears in the interface (for example the consent line "Patient ne recording ke liye haan kaha"). Patient-facing language is Hindi or Marathi.
- Always state the safety position plainly: "Parchi records the doctor's words. It does not diagnose or prescribe."

## Evidence on Hand

- Synthetic patients and sample dictations only. There are no real doctor testimonials, pilot results, usage metrics or clinical validation. Do not invent any.
- A public demo is deployed on Google Cloud Run (see README). Pre-recorded call prompts are in `public/call-prompts/`. The app icon is `app/icon.svg`.
- The ElevenLabs conversational handoff has not passed a live two-way call test, and Meta templates are still pending. Label both as unverified.

## Product Principles

1. **The doctor decides.** Parchi drafts and flags. Only the doctor confirms, and an edit always means confirming again.
2. **As fast as handwriting.** Any step that costs a doctor seconds between patients has to justify itself.
3. **Never hide uncertainty.** Show missing, ambiguous, unknown and no-response states plainly. Never smooth them over.
4. **Speak to the patient the way the patient understands.** Use their own language, by voice, on whatever phone they have.
5. **Claim only what is verified.** Keep live provider behaviour separate from code that merely exists.

## Accessibility & Inclusion

- Patients may have low literacy, read neither English nor Devanagari confidently, or have only a basic phone. Voice and phone channels are core, not extras.
- The interface mixes languages (`lang="hi"`, `lang="mr"`, `lang="en"`), so mark content language correctly and make sure Devanagari renders and reads well.
- Doctors work in noisy, interrupted settings across devices, so states must be clear at a glance and touch targets must work on a phone.

## Scope and evidence

The repo contains both browser-only demo and Postgres-backed paths. Real patient deployment, provider configuration, template approval, and live telephony behavior require separate verification. The README's older “preview only/no telephony” descriptions are historical and should be reconciled before using it as current product copy.
