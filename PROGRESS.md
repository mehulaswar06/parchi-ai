# Parchi progress and verification

Snapshot: 2026-12-13, local checkout `/Users/mehul/Documents/parchi-ai`, branch `elevenlabs-integration-conversational-ai`, HEAD `81afb65`. This is a repository inspection, not a fresh integration test or deployment audit.

## Confirmed in the inspected tree

- Git remote points to `https://github.com/mehulaswar06/parchi-ai.git`.
- Next.js app, prescription draft/review/confirmation, PDF and voice paths, medicine matching, revisions, dose/reminder, activity, call, and WhatsApp modules exist. `package.json` exposes parser/data/medicine/form/schedule/webhook/edits/auth checks.
- Neon serverless and Drizzle dependencies, Postgres data backend, and database client exist. Git history includes a Firestore-to-Postgres merge (`c39aed6`). This supports the reported migration direction; it does not independently prove the live Neon schema is current.
- Twilio voice and WhatsApp routes exist. The WhatsApp send route checks stored approved revision, consent, and allow-list, with Twilio and Meta branches.
- Uncommitted local work adds ElevenLabs call registration, a signed conversation tool route, post-call outcome handling, and activity changes. It is work in progress, not a verified working deployment.
- Historical `.beads` tickets report broad Round 3 scripted/browser/Neon checks and live Gemini tests. Those are prior reports, not tests rerun for this snapshot.

## Reported by the user, still requiring independent confirmation

- Neon migration completed and Twilio calling works. The tree supports these integrations but this inspection did not query Neon or place a call.
- WhatsApp send works. The code is present, but live send/status was not rerun here; Meta utility templates remain pending.

## Known gaps and cautions

- The root README still says WhatsApp and telephony are preview only, while current code has real routes. Treat that wording as stale until revised.
- `scripts/deploy-cloud-run.sh` says to run `npm run db:migrate`, but `package.json` has no such script. Actual schema application and production database state are unverified.
- The new conversational code is uncommitted and its configuration is absent from `.env.example`. ElevenLabs agent setup, real two-way call behavior, external retention settings, webhook delivery, and final deployment are unverified.
- No tests were run and no application code, Git history, or deployment was changed to create this documentation.

## Worktree state at snapshot

Tracked modifications existed in activity, call gather, auth gate, DB activity/calls/inbound, and inbound handler files. Untracked directories/files existed under activity assistance, call conversation, ElevenLabs webhook, and `lib/calls/conversation.ts`. Preserve and review them before further implementation.

## 13 December 2026 implementation check (after snapshot)

- Stayed on `elevenlabs-integration-conversational-ai` as directed. Added register-call after the Twilio outbound press-1 gate and an inbound post-PIN menu option, a call-scoped server-side tool, a signed post-call webhook that persists bounded fields only, inbound-call linkage after PIN verification, and Patient 360 call/assistance views. The existing IVR remains the fallback. See `docs/conversational-calls.md`.
- Verified local checks: `npm run lint`; parser, data, medicine, form, schedule, webhook, edits, auth, callstatus, inbound, activity and conversation scripts; `npx next build --webpack` passed. `npm run build` with Turbopack failed because its CSS loader could not bind a local process port, including in an escalated shell.
- Read-only Neon query confirmed `calls`, `call_events`, and `assistance_requests` tables exist. Read-only Twilio query showed recent completed outbound calls from the configured voice number and an inbound call. The number's incoming-number listing was empty, so its current inbound routing was not independently confirmed; no number settings were changed.
- ElevenLabs `/v1/user` returned HTTP 401 `missing_permissions`, and `/v1/convai/agents` returned HTTP 401. The local config lacks an agent ID, tool secret and webhook secret. No real ElevenLabs conversation, provider-side retention setting, or live dashboard outcome has been verified. No conversational deployment was made.
- Read-only Cloud Run listing found project `parchi-ai-2026`: service `parchi-ai` has ready revision `parchi-ai-00002-c9q` at `https://parchi-ai-owy3ad7zja-el.a.run.app`; a separate Meta webhook service is also present. Neither has been changed by this work.

## 13 December 2026 ElevenLabs browser setup

- In the signed-in ElevenLabs dashboard, created private draft agent `Parchi Suno Prescription Guide` (`agent_4301m9pa8mt1es5s52vmgya0c7sz`). Added a bounded doctor-approved instruction prompt, Hindi default with Marathi and English, and AI disclosure in the first message. Set both phone audio formats to μ-law 8000 Hz, enabled Zero Retention Mode and authentication, and disabled bursting, topic discovery, and sentiment analysis. Created one short `concern_summary` data field. These are dashboard observations, not a live call test.
- Added `ELEVENLABS_AGENT_ID` and a generated `PARCHI_CONVERSATION_TOOL_SECRET` to ignored local `.env.local`; values are not in Git. The code already passes `secret__parchi_tool_token` as a secret dynamic variable.
- The agent remains unpublished. Its Parchi webhook tool and post-call webhook are not configured. `ELEVENLABS_WEBHOOK_SECRET` and `PARCHI_ENABLE_CONVERSATIONAL_CALLS` remain unset, so existing phone behavior remains the fallback.
- A fresh read-only request to the ElevenLabs agents API with the existing local key returned HTTP 401. Its exact permission issue needs resolution before register-call can be verified. No live two-way call, provider callback, or deployment was tested or changed.
