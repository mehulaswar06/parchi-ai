# Parchi integrations

Updated 2026-12-13. This is an architecture and verification map. Never put actual credential values here; `.env.local` is private and ignored.

| Service | Current code path | Status and next check |
| --- | --- | --- |
| Neon Postgres | `lib/db/client.ts`, `lib/db/schema.ts`, `lib/data/backends/postgres.ts`; `POSTGRES_DB_URL` or `DATABASE_URL` | Migration reported complete; client/backend present. Verify live schema and database checks. |
| Twilio Voice | `lib/calls/`, `app/api/calls/`; `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VOICE_FROM`, `PARCHI_PUBLIC_BASE_URL` | Calls reported working. Verify current number/webhooks and real answered/no-answer paths. |
| ElevenLabs speech | `lib/voice/`, `/api/voice/`; API key, STT/TTS flags, voice IDs | Existing dictation and patient audio paths. Live configuration not inspected here. |
| ElevenLabs conversation | `lib/calls/agentCall.ts`, `lib/calls/conversation.ts`, `/api/calls/agent-start`, `/api/calls/conversation/tool`, `/api/webhooks/elevenlabs` (all commented out) | 2026-12-13: disabled by commenting out the code; the routes no longer exist at runtime. The ElevenLabs agent, `parchi_call` tool and post-call webhook in the ElevenLabs account were left as they were. Not live. |
| WhatsApp | `/api/whatsapp/send`, `lib/whatsapp/`, `/api/webhooks/whatsapp` (Meta), Twilio inbound/status routes | 2026-12-13, verified live on Cloud Run with the Meta Cloud API (Sai Medico app, published; WABA subscribed; webhook on the main service, field `messages`): an inbound text reached the signed webhook and matched the patient without storing text; the prescription text and approved voice note were sent and reported sent/delivered/read; a reminder with signed Taken / Not yet / Need help buttons was delivered and a tap was recorded as `taken` for the exact dose. Plain session messages only (24-hour window). Not yet: scheduled reminder job in the cloud (worker token + scheduler), STOP handling on the Meta path. Later the same day: a WhatsApp assistant (`lib/whatsapp/assistant.ts`) understands typed messages and voice notes (ElevenLabs STT in memory; rules first, Gemini labels only) and replies only with the approved prescription or fixed hi/mr phrases, with a signed "whose medicine?" picker for numbers shared by several patients; `/api/whatsapp/remind` sends doctor-triggered reminders; Cloud Scheduler `parchi-whatsapp-reminders` calls `dispatch-due` every 5 minutes. Verified live: welcome reply sent/delivered/read on a shared number, scheduler runs return 200, worker endpoint protected. Not yet verified live: prescription and voice-note replies, the picker tap, AI labelling, doctor-sent WhatsApp reminder taps, and an automatic reminder for a due dose. |
| Google Cloud Run | `scripts/deploy-cloud-run.sh`, Dockerfile | Parchi project `parchi-ai-2026` has `parchi-ai` at `https://parchi-ai-owy3ad7zja-el.a.run.app` (ready revision `parchi-ai-00002-c9q`) and `parchi-round3-webhook` at its own service URL. Neither is this conversational build. Deployment helper references a missing `db:migrate` package script. |
| Gemini | `lib/ai/`, `/api/extract`, `/api/correct` | Extraction/edit proposal paths; historical live checks reported in `.beads`, not rerun here. |

## Telephone contract

Keep Twilio as the phone transport and the existing call consent, access, and revision checks. ElevenLabs should receive only the approved instruction context needed for the call. Conversation tools may read the current approved dose/context and record an explicit response or help request; they must not create clinical advice or mutate the prescription. Store call status, bounded outcome flags, and a limited concern summary. Do not store full conversational recordings/transcripts in Parchi. Verify the provider's own retention setting separately.

## WhatsApp contract

`WHATSAPP_PROVIDER=twilio` is the default in code. Meta direct delivery requires approved utility templates and its own credentials and webhook setup. A send must use the stored latest approved revision, patient consent, and demo allow-list. A provider API success is distinct from delivered/read status; verify callbacks before reporting delivery.

## Configuration hygiene

Read `.env.example` for the older documented variables, then compare with current code. It lacks the new conversational variables. Keep credentials in local environment or Secret Manager, never in Git or these files. Treat references in README/deploy notes to Firestore or a nonexistent migration script as stale until checked.
