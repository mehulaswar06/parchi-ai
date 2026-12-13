# Parchi decisions

Updated 2026-12-13. “Decision” records intended direction; it does not certify a production integration.

| Area | Current decision | Consequence |
| --- | --- | --- |
| Clinical authority | Doctor approves each prescription; AI drafts and proposes only. | Block unresolved issues, keep evidence traceable, and derive outputs from the approved revision. |
| Persistence | Neon Postgres migration is reported complete; Postgres is the shared canonical backend. | Retain browser local mode for keyless demo. Do not plan new Firestore work. Verify specific live tables/migrations separately. |
| Revisions | Approved revisions are immutable; edits reopen and require renewed approval. | Revoke or supersede stale audio, codes, reminders, and future dose events. |
| Telephone | (2026-12-13, user decisions) The Twilio press-1 IVR is the telephone channel: press 1, the patient's permanent 6-digit call code (one unique code per patient, always shown on the profile; replaces the per-revision random PIN on calls), approved audio, and a language change that asks for the same PIN again, with ElevenLabs-voiced fixed prompts. All ElevenLabs conversational AI code (register-call handoff, PIN-gated agent calls, agent tool and post-call webhook) is commented out, not deleted; the ElevenLabs account configuration is untouched. | Live handoff tests dropped at the media stream on the Twilio trial account, and agent calls need an upgraded Twilio account. Restoring means uncommenting `lib/calls/agentCall.ts`, `lib/calls/conversation.ts` and their three routes. |
| Doctor access | (2026-12-13, user decision) No doctor login: the login page, auth routes and session gate are removed locally, on the branch and in the cloud. | Anyone with the app URL can use the doctor app with the shared synthetic data. Remaining protections: signed provider callbacks, worker token, signed audio tokens, consent and allow-list checks, rate limits and the patient's PIN on calls. |
| Data storage | (2026-12-13, user decision) One shared Postgres database for every page and device: no browser-only mode and no demo access code. If the database is unreachable the app shows an error with Retry, never browser data. | Everything the doctor creates is immediately visible to calls, WhatsApp, reminders and other devices. Anyone with the app URL can read and edit the shared synthetic data; same-origin checks and rate limits still apply. |
| Chat | No separate chatbot. | Put conversational work in the telephone call experience. |
| Conversation retention | No full call recordings or full call transcripts. | Save only needed structured outcome, limited concern summary, status, and follow-up flags. Existing prescription dictation text is a different data path. |
| WhatsApp | Existing send path is reported working; Meta utility templates remain pending. | Verify provider-specific delivery and template approval before calling Meta production ready. |
| Demo and privacy | Synthetic data, server-side secrets, explicit consent, and limited provider exposure. | Do not document credentials or claim real-world clinical readiness. |
| Deployment | Google Cloud Run is the intended host; Mumbai region appears in repo notes. | Verify active service, configuration, and exact revision before claiming a deploy. |

## Open implementation choices

- Final ElevenLabs agent prompt, tools, language behavior, webhook configuration, and real call acceptance must be reviewed against the live service.
- Decide and document how long structured call outcomes are retained. No retention period was established in the reviewed material.
- Reconcile old README and environment template claims with the current architecture after provider verification.
