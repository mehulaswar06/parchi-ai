# Parchi repository instructions

Read `PRODUCT.md`, `DECISIONS.md`, `TASKS.md`, `PROGRESS.md`, and `INTEGRATIONS.md` before substantial work. Compare their claims with the current tree and tests; update the relevant file when a decision or verified milestone changes. `README.md` includes older claims about persistence, WhatsApp, and telephony, so do not treat it as the sole current status source.

## Product and safety

- Parchi is a doctor supervised prescription documentation aid for Indian outpatient care. It does not diagnose, choose medicines, or prescribe. Use synthetic data for demos and tests.
- Preserve the doctor review and explicit confirmation gate. AI can draft or propose edits; it cannot silently change a medicine or resolve an ambiguity. Use the approved revision as the source for patient PDF, audio, calls, messages, and reminders.
- Respect consent and the current approved revision before contacting a patient. Do not mark a dose taken merely because a call connected or instructions played.
- Keep server credentials server side, validate provider callbacks, and avoid logging clinical text or secrets. Do not persist full conversational call recordings or transcripts. The ordinary prescription dictation transcript is a separate, existing workflow.

## Engineering workflow

- Inspect the current branch, worktree, and existing tests before editing. This checkout may contain unfinished changes; preserve them.
- Keep Postgres/Neon as the canonical shared data backend; browser local mode remains a demo fallback. Do not reintroduce Firestore as the target architecture.
- Extend the existing Twilio phone flows with ElevenLabs two-way conversation. Do not create a separate in-app chatbot. Keep a safe fallback when the conversational provider is unavailable.
- Verify behavior with targeted tests and, where claims depend on external providers, a real integration check. Label untested provider or deployment claims as unverified.
- Do not commit, push, or deploy unless the current task explicitly authorizes it. Never include credentials, real patient data, or `.env.local` values in documentation or logs.

## Repository map

Next.js App Router UI and endpoints live in `app/`; data, safety, calls, WhatsApp, and AI logic live in `lib/`; checks and deployment helpers live in `scripts/`. `package.json` lists runnable checks. `.beads/issues.jsonl` records historical tickets and their own verification notes. See `PROGRESS.md` for the distinction between code present and live behavior verified.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
