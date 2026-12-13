# Parchi next work

Updated 2026-12-13. Priority order reflects the current Round 3 telephone and integration focus. Check `.beads/issues.jsonl` before duplicating a ticket.

## P0 — Complete and verify two-way telephone calls

- Resolve the existing ElevenLabs API key's HTTP 401 on `/v1/convai/agents` with an appropriately scoped key, without storing it in Git. Finish and publish the private draft agent only after its Parchi tool, structured outcomes, and post-call webhook are configured and checked.
- Review the uncommitted `app/api/calls/conversation/`, `app/api/webhooks/elevenlabs/`, `lib/calls/conversation.ts`, and related changes as one unfinished work set.
- Configure the existing Twilio number and ElevenLabs agent for an approved call; verify inbound/outbound scope, Hindi/Marathi conversation, replay, help/callback, and fallback to existing IVR if handoff fails.
- Ensure provider tool calls are scoped to a signed call and current approved revision. A connected/answered call must not imply instructions were heard or a dose was taken.
- Verify no full call audio/transcript is saved or logged by Parchi; check the external ElevenLabs retention setting and post-call payload path. Only bounded structured outcomes may enter the activity view.
- Acceptance: real test calls complete both ways, correct prescription and consent are enforced, explicit response is recorded once, fallback and error states are visible, and tests/build pass. Mark any unrun live scenario unverified.

## P1 — WhatsApp and patient follow-up

- Confirm the reported working Twilio WhatsApp send with an allow-listed test number, status callback, consent, and approved revision. Document the tested environment and date.
- Finish Meta utility template approval/configuration if Meta direct sending is required. Test Hindi/Marathi template language, quick reply, delivery status, and voice note opening before marking production ready.
- Check the activity view for call outcomes, assistance requests, and adherence; verify help/callback workflows in a browser against Postgres.

## P1 — Repository and deployment truth

- Reconcile `README.md` and `.env.example` with current Postgres, WhatsApp, and telephone implementation. They contain older statements and missing conversational settings.
- Resolve the mismatch between `scripts/deploy-cloud-run.sh` referencing `npm run db:migrate` and `package.json` lacking that script. Verify the actual schema migration process and active Neon state before changing guidance.
- Run targeted local checks, a production build, database checks against a disposable synthetic namespace, and live provider checks only with suitable test credentials. Record commands, date, and outcome in `PROGRESS.md`.
- Confirm which branch/revision, if any, is deployed on Cloud Run. Keep local progress separate from deployed progress.

## Working rule

Do not mark an item complete solely because a route exists, a ticket is closed, or a provider was reported working in chat. Record the exact test and remaining gap. Obtain explicit task authorization before commit, push, or deploy.
