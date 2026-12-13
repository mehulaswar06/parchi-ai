# Parchi decisions

Updated 2026-12-13. “Decision” records intended direction; it does not certify a production integration.

| Area | Current decision | Consequence |
| --- | --- | --- |
| Clinical authority | Doctor approves each prescription; AI drafts and proposes only. | Block unresolved issues, keep evidence traceable, and derive outputs from the approved revision. |
| Persistence | Neon Postgres migration is reported complete; Postgres is the shared canonical backend. | Retain browser local mode for keyless demo. Do not plan new Firestore work. Verify specific live tables/migrations separately. |
| Revisions | Approved revisions are immutable; edits reopen and require renewed approval. | Revoke or supersede stale audio, codes, reminders, and future dose events. |
| Telephone | (2026-12-13, user decision; replaces the register-call handoff after press-1) Keep the Twilio press-1 IVR unchanged, without any ElevenLabs handoff. Add a separate end-to-end ElevenLabs flow: the existing Twilio number is imported into ElevenLabs, Parchi starts calls through ElevenLabs' outbound-call API, and the agent discloses nothing until the patient's spoken 6-digit prescription PIN is verified by the Parchi tool. | Three register-call handoff tests on the Twilio trial account dropped at the media stream. Importing the number lets ElevenLabs take over its inbound routing, so the inbound PIN IVR (Parchi Suno) is unavailable while the number is imported. Consent, allow-list, current approved revision, explicit dose statements and no stored recordings/transcripts still apply. |
| Chat | No separate chatbot. | Put conversational work in the telephone call experience. |
| Conversation retention | No full call recordings or full call transcripts. | Save only needed structured outcome, limited concern summary, status, and follow-up flags. Existing prescription dictation text is a different data path. |
| WhatsApp | Existing send path is reported working; Meta utility templates remain pending. | Verify provider-specific delivery and template approval before calling Meta production ready. |
| Demo and privacy | Synthetic data, server-side secrets, explicit consent, and limited provider exposure. | Do not document credentials or claim real-world clinical readiness. |
| Deployment | Google Cloud Run is the intended host; Mumbai region appears in repo notes. | Verify active service, configuration, and exact revision before claiming a deploy. |

## Open implementation choices

- Final ElevenLabs agent prompt, tools, language behavior, webhook configuration, and real call acceptance must be reviewed against the live service.
- Decide and document how long structured call outcomes are retained. No retention period was established in the reviewed material.
- Reconcile old README and environment template claims with the current architecture after provider verification.
