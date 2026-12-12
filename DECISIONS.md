# Parchi decisions

Updated 2026-12-13. “Decision” records intended direction; it does not certify a production integration.

| Area | Current decision | Consequence |
| --- | --- | --- |
| Clinical authority | Doctor approves each prescription; AI drafts and proposes only. | Block unresolved issues, keep evidence traceable, and derive outputs from the approved revision. |
| Persistence | Neon Postgres migration is reported complete; Postgres is the shared canonical backend. | Retain browser local mode for keyless demo. Do not plan new Firestore work. Verify specific live tables/migrations separately. |
| Revisions | Approved revisions are immutable; edits reopen and require renewed approval. | Revoke or supersede stale audio, codes, reminders, and future dose events. |
| Telephone | Use ElevenLabs register-call after Twilio's existing outbound press-1 gate. | Parchi keeps Twilio routing and the inbound PIN IVR; registration failures fall back to approved-audio playback. Native number import could reconfigure inbound routing. |
| Chat | No separate chatbot. | Put conversational work in the telephone call experience. |
| Conversation retention | No full call recordings or full call transcripts. | Save only needed structured outcome, limited concern summary, status, and follow-up flags. Existing prescription dictation text is a different data path. |
| WhatsApp | Existing send path is reported working; Meta utility templates remain pending. | Verify provider-specific delivery and template approval before calling Meta production ready. |
| Demo and privacy | Synthetic data, server-side secrets, explicit consent, and limited provider exposure. | Do not document credentials or claim real-world clinical readiness. |
| Deployment | Google Cloud Run is the intended host; Mumbai region appears in repo notes. | Verify active service, configuration, and exact revision before claiming a deploy. |

## Open implementation choices

- Final ElevenLabs agent prompt, tools, language behavior, webhook configuration, and real call acceptance must be reviewed against the live service.
- Decide and document how long structured call outcomes are retained. No retention period was established in the reviewed material.
- Reconcile old README and environment template claims with the current architecture after provider verification.
