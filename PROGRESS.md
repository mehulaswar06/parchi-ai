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
- The new conversational code is uncommitted and its configuration is absent from `.env.example`. The private agent, Parchi tool, and workspace HMAC webhook are present in the ElevenLabs dashboard. The webhook is visibly selected in the agent's Security override with Transcript on and Audio off; workspace-wide default is unassigned. Callback delivery, real two-way call behavior, and final deployment remain unverified. Zero Retention Mode is on in the dashboard, but provider-side retention behavior has not been live-tested.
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
- The agent remains unpublished. ElevenLabs dashboard setup includes the private agent, the `parchi_call` webhook tool attached to that agent, and a workspace HMAC post-call webhook. The generated HMAC secret is saved only in ignored `.env.local`. The Parchi agent's Security override visibly selects the post-call webhook, with Transcript on and Audio off; workspace-wide default is unassigned. Callback/live call delivery have not been confirmed. `PARCHI_ENABLE_CONVERSATIONAL_CALLS` remains unset, so existing phone behavior remains the fallback.
- A replacement ElevenLabs API key returned HTTP 200 for read-only `/v1/convai/agents` and the configured agent lookup. No live two-way call, provider callback delivery, or conversational deployment has been verified.
- 2026-12-13: After removing the ElevenLabs handoff, a live Twilio IVR call on the synthetic test prescription was verified end to end through the ngrok tunnel: answered, press 1 played the approved Hindi audio to completion, press 2 recorded an assistance request, call completed (57 s). The separate PIN-gated ElevenLabs flow is code-complete but blocked: ElevenLabs number import requires a paid (upgraded) Twilio account.
- 2026-12-13: Twilio IVR now requires the 6-digit prescription PIN after press 1 (3 wrong full codes end the call; incomplete entries from dropped key tones are re-prompted without using an attempt). Menu 3 offers Hindi/Marathi and asks for the same PIN again before playing that language. Fixed call phrases are pre-generated ElevenLabs recordings (`npm run calls:prompts`, public/call-prompts) with Twilio <Say> fallback, in the patient's language. Verified live on the synthetic test prescription: incomplete entry re-prompted, PIN accepted, Hindi audio completed, language change to Marathi with re-entered PIN played Marathi audio, help request recorded (Marathi confirmation), 161 s.
- 2026-12-13: Calls now ask for the patient's permanent 6-digit call code (`patient_codes` table, unique per patient, created on first view or call start, shown on the patients page and after confirmation) instead of the per-revision random PIN. The code only plays audio while the prescription is confirmed on the revision the call started with. The inbound PIN line also resolves patient codes to the patient's latest confirmed prescription. Backfilled codes for all 10 existing patients (`scripts/backfill-patient-codes.ts`). Verified against Neon: stable, unique, wrong code and stale revision rejected, inbound lookup works.
- 2026-12-13: WhatsApp via Meta verified end to end on Cloud Run: published Sai Medico app, webhook on the main service, WABA subscription added for Sai Medico, token and app secret in Secret Manager. Inbound text matched the patient (text not stored); prescription text + voice note sent/delivered/read; a signed button reminder tap was recorded as `taken` for the right dose. Reminders still need a scheduled `dispatch-due` job in the cloud; STOP on the Meta path is not implemented.
- 2026-12-13: WhatsApp assistant deployed (Cloud Run `parchi-ai-00015-rc2`, CPU always allocated for after-response replies; `PARCHI_WORKER_TOKEN` and `PARCHI_DEMO_ACCESS_CODE` in Secret Manager so cloud data mode and the reminder job work). Cloud Scheduler `parchi-whatsapp-reminders` runs `dispatch-due` (`channel: whatsapp`) every 5 minutes (IST) and returns 200. Live: a "hi" from a number shared by three synthetic patients got the shared-number welcome (sent/delivered/read). Not yet verified live: prescription text + voice-note replies, the whose-medicine picker, voice-note transcription replies, AI-labelled messages, doctor-sent WhatsApp reminders, and an automatic reminder for a due dose.
