# Parchi product context

## Purpose

Parchi helps a busy doctor dictate in Hindi, Marathi, English, or a mix, turn that dictation into a structured prescription draft, resolve missing or ambiguous details, and explicitly approve the result. A patient should receive understandable instructions through print, audio, WhatsApp, or an ordinary telephone call. The doctor remains responsible for every medical decision.

## Core journey

1. Select or create a patient and capture the required recording/contact consent.
2. Dictate or type the encounter. Show the captured text and a proposed structured draft.
3. Flag unplaced content, unknown medicines, missing dose/form/frequency/duration, and unsafe ambiguity. Permit previewed voice or text corrections.
4. Doctor reviews and confirms a versioned prescription. Editing a confirmed prescription reopens it, preserves the old revision, invalidates stale outputs and future reminders, and requires reconfirmation.
5. Generate the PDF and Hindi/Marathi patient instructions from the latest approved revision only.
6. With patient consent and a suitable number, send approved instructions through WhatsApp or place a phone call. Record delivery/access and explicit patient responses for the doctor.

## Round 3 focus

- Make existing Twilio telephone calls genuinely two-way using ElevenLabs conversational telephony. The patient should hear the approved instructions, ask for repetition or clarification within the approved scope, and request help or a callback. Keep the existing telephone entry point and relevant IVR safeguards.
- A call must not turn conversation into medical advice, invent a treatment, or change a prescription. Record only bounded structured outcomes and short concern summaries needed for follow-up; do not keep full call audio or transcripts.
- Do not build a separate chatbot. The conversational feature belongs inside the phone experience.
- WhatsApp sending is reported working through the existing Twilio path. Meta utility templates are still pending approval/setup. Distinguish sandbox success from production delivery.
- Give doctors a patient activity view with calls, access, assistance, and adherence. Show unknown/no-response distinctly from taken or not-taken.

## Scope and evidence

The repo contains both browser-only demo and Postgres-backed paths. Real patient deployment, provider configuration, template approval, and live telephony behavior require separate verification. The README's older “preview only/no telephony” descriptions are historical and should be reconciled before using it as current product copy.
