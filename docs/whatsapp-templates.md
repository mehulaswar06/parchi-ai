# WhatsApp templates to submit in Meta (parchi-ai-tr1)

Category for all: **Utility**. Submit each template once **per language the patients use** (the sender passes the patient's
language code as the template language: `hi`, `mr`, and `en`/`kn` if used). Names must match the env vars below exactly.
Wording is yours to write; Meta rejects promotional tone, so keep it plain and transactional. Do not put medicine
dosage advice in the body beyond what the sender fills in.

| Template name (env override) | Body params | Buttons (quick reply, in this order) | Sent by |
|---|---|---|---|
| `parchi_prescription` (`WHATSAPP_TEMPLATE_NAME`) | `{{1}}` patient, `{{2}}` doctor, `{{3}}` date | 1 Listen (opens the 24-hour window for the audio) | `lib/whatsapp/graph.ts` `sendPrescriptionTemplate` |
| `parchi_reminder` (`WHATSAPP_REMINDER_TEMPLATE_NAME`) | `{{1}}` patient first name, `{{2}}` medicine and units (e.g. "Paracetamol (1 tablet)"), `{{3}}` local time | 1 Taken, 2 Not yet, 3 Need help | `lib/whatsapp/reminder.ts` |
| `parchi_followup_condition` (`WHATSAPP_FOLLOWUP_TEMPLATE_PREFIX` + `_condition`) | `{{1}}` patient first name | 1 Better, 2 Same, 3 Worse | `lib/whatsapp/followUpSender.ts` |
| `parchi_followup_doctor` (prefix + `_doctor`) | `{{1}}` patient first name | 1 Yes, 2 No | same |
| `parchi_followup_meds` (prefix + `_meds`) | `{{1}}` patient first name | 1 Yes, 2 Partly, 3 No | same |

Button ORDER matters: the app maps button position to the answer code (taken / not_yet / need_help; better / same / worse;
yes / no; yes / partly / no). The button text can be in the patient's language.

Also needed before sending:
- `PARCHI_REMINDER_REF_SECRET` (32+ chars): signs the button payloads.
- `WHATSAPP_ALLOWED_NUMBERS`: reminders and follow-ups only go to numbers on this list.
- Webhook: subscribe the app to `messages` and set the callback to `/api/webhooks/whatsapp` with the app secret configured.
- Voice notes (second half of parchi-ai-tr1): confirm whether Meta needs Opus in OGG for audio to render as a voice note, and
  whether ElevenLabs can output it. Not started.
