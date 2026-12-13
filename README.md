# Parchi — *Bolkar likho. Samajhkar lo.*

> **The doctor shouldn't have to type. The patient shouldn't have to read.**

**A voice-first prescription assistant for Bharat.**
A doctor speaks in Hindi, Marathi, English or a mix. Parchi turns the dictation into a structured prescription draft, flags everything missing or ambiguous, waits for the doctor to review and sign, then produces a printable prescription and a patient-language voice message.

> **Parchi records the doctor's words. It does not diagnose or prescribe.**
> Hackathon prototype using **synthetic data only** — not a medical device, not for clinical use. Provider-backed messages and calls are restricted to consented, allow-listed test numbers when enabled.

**Live demo:** https://parchi-ai-971509146307.asia-south1.run.app · **Repository:** https://github.com/mehulaswar06/parchi-ai

The live demo (Google Cloud Run, Mumbai) has ElevenLabs speech-to-text, Gemini extraction/corrections and ElevenLabs Hindi/Marathi audio enabled, with public-demo rate limits. Use synthetic data only.

---

## The problem

A doctor at a PHC/CHC or district-hospital OPD may see 80–150 patients a day. Prescriptions are handwritten in seconds, often illegible, and patients — many of whom don't read English — leave unsure how many tablets to take, when, or for how long. Typing into an EMR costs time the doctor doesn't have.

## The solution

Parchi lets the doctor keep doing what is fastest — speaking — and adds the safety rails a busy OPD needs:

1. **Dictate** in natural mixed-language speech (*"Paracetamol 650 din mein teen baar khane ke baad, paanch din…"*).
2. **Structure** it into a strict prescription schema — without inventing anything that wasn't said.
3. **Review**: missing doses, ambiguous frequencies, unknown medicine names and duplicate ingredients are **blockers**; nothing can be signed until the doctor resolves them.
4. **Correct by voice**: *"Azithromycin teen din nahi, paanch din"* changes exactly one field, with a before/after preview.
5. **Confirm & sign** (demo identity) → A5 PDF with a *SAMPLE* watermark, plus a Hindi/Marathi spoken instruction message for the patient.

## Core features

| Feature | Keyless demo | With optional keys |
|---|---|---|
| Dashboard, patients, follow-ups (synthetic data, no login) | ✅ | ✅ |
| Dictation | Sample dictation, typing, browser speech recognition | **ElevenLabs Scribe v2 Medical** speech-to-text |
| Draft structuring | Deterministic Hinglish rule-based parser | **Gemini** multilingual extraction (Devanagari, Marathi, English, mixed) |
| Safety review | Missing-field blockers, ambiguity clarifications, catalog matching (no silent substitution), duplicate-ingredient alerts | same |
| Corrections | Local correction parser | **Gemini** voice/text corrections with clarification prompts |
| Doctor confirmation | Demo identity + content fingerprint; any edit invalidates it | same |
| Printable prescription | A5 PDF with SAMPLE / NOT FOR CLINICAL USE watermark | same |
| Patient audio | Browser speech synthesis (clearly labelled fallback) | **ElevenLabs eleven_v3** Hindi & Marathi MP3 voice message |
| WhatsApp message | Local preview | Twilio send and signed Meta webhook paths, subject to provider setup and allow-list |
| Follow-up phone check-in | On-screen simulation | Twilio outbound call and reminder IVR, subject to consent and allow-list |
| Parchi Suno (basic-phone call-in line) | Unavailable | Twilio inbound PIN-verified IVR; conversational handoff is under configuration |

### Actual vs simulated delivery
- **Real:** printable PDF download; real MP3 audio file you can play and download (with ElevenLabs configured).
- **Provider-backed when enabled:** Twilio outbound calls and an inbound prescription-PIN IVR exist. WhatsApp supports Twilio send and a signed Meta webhook. These paths use approved revisions, consent and demo allow-lists. The ElevenLabs conversational handoff is implemented behind a disabled flag; it requires agent, tool and webhook configuration and has not passed a live two-way call test. See [conversational call setup](docs/conversational-calls.md).

## End-to-end workflow

```
Landing page (/) ─► Experience Parchi ─► Dashboard (/dashboard) ─► New Prescription
   │  pick/enter synthetic patient · tick consent ("Patient ne recording ke liye haan kaha")
   ▼
Dictate (mic / sample / type) ──► editable transcript (original capture preserved)
   ▼
Generate draft  ── Gemini (if enabled) ─┐
                └─ local parser ────────┴─► structured draft {diagnosis, medicines[], advice[], follow_up_days}
   ▼
Doctor review: red blockers · yellow warnings · inline edits · "Correct by voice or text"
   ▼
Doctor Confirm & Sign  (content fingerprint; any later edit invalidates confirmation + outputs)
   ▼
A5 PDF  ·  Patient audio (Hindi/Marathi)  ·  WhatsApp preview (not sent)  ·  Follow-up simulation
```

## Technology stack

- **Next.js 16** (App Router) · **React 19** · **TypeScript** · **Tailwind CSS 4** · lucide-react
- **Zod** for every AI/API contract · **jsPDF** for the A5 prescription
- **ElevenLabs** Speech-to-Text (`scribe_v2_medical`, fallback `scribe_v2`) and Text-to-Speech (`eleven_v3`)
- **Google Gemini** via `@google/genai` (`gemini-3.5-flash-lite`, fallback `gemini-3.1-flash-lite`)
- Browser `localStorage` (records) and IndexedDB (generated audio) — no database
- Docker (Next.js standalone, non-root) · GitHub Actions CI

## Architecture

```
Browser (client components)                         Next.js server (route handlers)
───────────────────────────                         ───────────────────────────────
app/page.tsx         landing page (static)          /api/health/voice   STT + TTS status (no secrets)
app/(app)/dashboard  working app dashboard
app/new              patient + dictation            /api/health/ai      Gemini status (no secrets)
app/rx/[id]          review ↔ confirmed outputs     /api/voice/transcribe  audio → ElevenLabs STT
app/patients, app/followups                         /api/extract        transcript → Gemini → Zod
lib/parser.ts        deterministic Hinglish parser  /api/correct        correction → Gemini → Zod
lib/validate.ts      blockers / warnings / fingerprint  /api/voice/synthesize  confirmed draft → script → ElevenLabs TTS
lib/ai/*             Gemini output post-processing  lib/rateLimit.ts    per-IP + daily caps, same-origin check
lib/voice/*          recorder, audio cache          lib/ai/gemini.ts    model fallback chain, timeouts
lib/pdf.ts, lib/script.ts, lib/spoken.ts
```

Key design rules: API keys live only on the server; AI output is always re-validated against the transcript and the current draft (untraceable medicines are discarded, unknown names are never swapped for a "close" catalog drug); the TTS endpoint never speaks arbitrary text — it rebuilds the script server-side from the confirmed draft and rejects content whose fingerprint doesn't match the doctor's confirmation.

## Quick start — no API keys needed

### Docker (recommended for judges)

```bash
git clone https://github.com/mehulaswar06/parchi-ai.git
cd parchi-ai
docker compose up --build
```

Open **http://localhost:3000** for the Parchi landing page, then click **Experience Parchi** (or go to **/dashboard**) for the working app. No `.env` file, API key or login is required — the app starts in **keyless demo mode** (sample dictation, local parser, browser speech, PDF, browser-voice fallback).

### Node.js

```bash
npm ci
npm run dev                 # http://localhost:3000
# or production:
npm run build && npm start  # binds 0.0.0.0:$PORT (default 3000)
```

Requires Node.js ≥ 20.9.

## Optional AI configuration

Advanced features need your own credentials. Copy the template and fill in what you have:

```bash
cp .env.example .env.local      # for npm run dev / npm start
# or, for Docker, export the variables in your shell before `docker compose up --build`
```

| Variable | Purpose | Default |
|---|---|---|
| `PARCHI_ENABLE_AI`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS` | Gemini extraction & corrections | off · `gemini-3.5-flash-lite` · `gemini-3.1-flash-lite` |
| `PARCHI_ENABLE_ELEVENLABS`, `ELEVENLABS_API_KEY`, `ELEVENLABS_STT_MODEL` | ElevenLabs speech-to-text | off · `scribe_v2_medical` |
| `PARCHI_ENABLE_TTS`, `ELEVENLABS_TTS_MODEL`, `ELEVENLABS_TTS_VOICE_ID[_HI\|_MR]` | ElevenLabs patient audio | off · `eleven_v3` |
| `PARCHI_LIMIT_*` | Public-demo rate limits | see `.env.example` |

Each feature turns on only when its flag is `true` **and** its key is present. Check status at `/api/health/ai` and `/api/health/voice`.

## Data modes & persistence (Round 3 foundation)

Parchi always shows where data lives, in a bar under the header:

| Mode | When | Where records live | Shared across devices? |
|---|---|---|---|
| **Browser-only** (default, keyless) | `PARCHI_DATA_MODE` unset | this browser's `localStorage` | **No** |
| **Cloud demo** | `PARCHI_DATA_MODE=postgres` + settings below, and the visitor enters the demo access code | Postgres (Neon, server-side) — the single canonical copy; the browser keeps only an in-memory cache | Yes, for every signed-in session |

On a cloud-enabled server a visitor without the code can still choose **Continue with browser-only data** — it is labelled as such.

| Variable | Purpose |
|---|---|
| `PARCHI_DATA_MODE` | `postgres` to enable cloud mode (anything else = browser-only) |
| `POSTGRES_DB_URL` | Neon connection string (required in postgres mode) |
| `PARCHI_DATA_ENV` | isolated namespace, must start with `demo-` or `test-` (default `demo-synthetic`) |
| `PARCHI_DEMO_ACCESS_CODE` | ≥ 8 chars; exchanged for a 12 h httpOnly, SameSite=Strict, HMAC-signed session cookie |
| `PARCHI_SESSION_SECRET` | ≥ 32 chars; signs the session cookie |

The database URL is server-only, and no database credentials ever reach the browser (all access goes through `/api/data/*`). If any setting is missing the server reports `misconfigured` at `/api/data/status` and stays in browser-only mode.

**Records** (table `parchi_docs`, keyed by `(env, collection, id)`; tables are created on first use): `patients`, `prescriptions` (working draft), `prescriptionRevisions` (`{rxId}_r{n}`, immutable approved snapshots), and the contracts `doseEvents`, `patientResponses`, `followUpAlerts` (no reminder scheduling yet).

**Approval** (`lib/data/approval.ts`, identical in both modes): the server re-validates the *stored* draft, requires the fingerprint the doctor reviewed (`409` if it changed), refuses unresolved blockers (`422`), and is idempotent on an idempotency key and on unchanged content. It then records revision *n* with a medicine-level snapshot. Editing or reopening a confirmed prescription marks the active revision `superseded` (its snapshot is never mutated), invalidates outputs derived from it (patient audio, future dose events), and requires a new confirmation, which becomes revision *n+1*. Generated patient audio is associated with its exact revision (metadata only; audio stays on the device).

## Medicine registry, matching & course quantity (Round 3 step 2)

**Registry** (`lib/medicines/registry.ts`, offline): 31 generic medicines · 45 Indian generic products from the official PMBI **Jan Aushadhi** Product & MRP list (each with its Drug Code) · 14 brand products mapped **only** from the brand owner's own document (Haleon/Crocin, GSK India/Calpol & Augmentin, Sanofi/Combiflam, Alkem/Pan, Micro Labs/Dolo, Cipla/Okacet, Abbott/Brufen) or a regulator dossier (Electral) · 27 ingredients, 26 anchored to **RxNorm** ingredient RxCUIs (identity only — RxNorm is US-centric). Brands seen only on retailer sites are deliberately not mapped. This is **not** full Indian market coverage.

**Matching** (`lib/medicines/match.ts`, deterministic): exact generic → verified brand → brand family + spoken strength (only if one documented composition fits) → controlled spoken variants → approximate suggestions. Only the first two auto-select, and the doctor must still **confirm** each match (a blocker otherwise). Variants/approximate/ambiguous/unknown names stay as dictated until the doctor chooses a candidate, rejects it, or verifies the name as spoken. Strength conflicts with a documented brand block confirmation.

**Dosage form** (`lib/medicines/form.ts`): every line records the form *and its provenance* — `explicitly_dictated` ("goli"/"गोली"/"tab" = tablet, "capsule", "syrup"/"सिरप", "suspension", "drops", "injection", "sachet", "powder"), `verified_catalogue_inference` (only from an exact manufacturer-documented product such as Dolo 650, and approved only when the doctor confirms that match), `doctor_selected`, or `unresolved`. Generic names are never used to infer a form (the registry lists only oral solids), so bare "Paracetamol" asks once: "Tablet, syrup or another form?". A dictated form that contradicts the documented product, or two forms dictated, blocks confirmation. Changing the form clears an incompatible dose instead of converting it.

**Quantity** (`lib/medicines/quantity.ts`): exact fractions, never rounded — `units per dose × doses/day × days`, or the sum of slot quantities for patterns like `1-0-1`. No total for PRN, tapering, irregular or unknown schedules, missing dose/duration, or liquids/sachets. Part-tablets are flagged for splitting/dispensing review. Totals are shown on the review screen, the confirmed view and the PDF, and are stored in the immutable revision snapshot.

## Medication reminder scheduling (Round 3 step 3)

When a prescription is confirmed, Parchi **proposes** one reminder schedule per medicine from the approved revision snapshot (never from the editable draft). Nothing is scheduled until the doctor accepts it (**Enable reminders** / **Enable all suggested reminders**), and the times are *communication* windows only — dose, frequency, duration and food instructions are unchanged.

| Approved frequency | Suggested reminders (Asia/Kolkata, editable) |
|---|---|
| Once a day | 8:00 AM |
| "Subah" (morning) | 8:00 AM |
| Night (HS, "raat ko") | 9:00 PM |
| Morning & evening ("subah shaam") | 8:00 AM, 7:00 PM |
| Twice a day (no periods) | 8:00 AM, 8:00 PM — *not* every 12 hours |
| Three times a day (no periods) | 8:00 AM, 2:00 PM, 8:00 PM — *not* every 8 hours |
| Slot pattern (1-0-2, 1-1-1, 1-0-0-1) | 8 AM / 2 PM / 7 PM (/ 9 PM); one reminder per **non-zero** slot with its own quantity |
| Every 6 / 8 / 12 hours (explicit) | interval kept exactly; the doctor enters the first-dose time |
| Four times a day | no default — the doctor enters the times |
| SOS / PRN, tapering, unknown frequency, missing dose / duration, dose–form conflict | **not scheduled** (reason shown; prescription stays approved) |

Each accepted schedule generates deterministic dose events (UTC `scheduledAt`, local date/time, units per administration, approved-instruction reference). Editing a reminder time cancels only **future** events and creates new ones; re-sending the same request writes nothing (deterministic ids, transactional). Editing or reopening an approved prescription supersedes its schedules and their future events (past events are kept); new schedules come only from the newly confirmed revision.

`POST /api/worker/dispatch-due` (Bearer `PARCHI_WORKER_TOKEN`, Firestore mode) is the provider-neutral due-event processor for a future scheduled job: it checks that the event is still scheduled and within its window, the schedule is accepted and active, the revision is current, and the patient has communication consent, then records one **prepared** dispatch attempt with a reference-only payload. It sends nothing, never marks a reminder delivered and never marks a dose taken.

## Meta WhatsApp webhook

`GET|POST /api/webhooks/whatsapp`, deployed as its own Cloud Run service (`PARCHI_SERVICE_ROLE=whatsapp-webhook`). On that service `proxy.ts` returns 404 for every other route.

- **GET:** Meta's verification handshake. Echoes `hub.challenge` (text/plain) only for `hub.mode=subscribe` and the matching `WHATSAPP_VERIFY_TOKEN`; otherwise 403.
- **POST:** the `X-Hub-Signature-256` HMAC over the **raw body** with `META_APP_SECRET` is verified (constant time) before any parsing, with a 256 KB limit and a strict envelope check. Each message or status transition is recorded once in a transaction keyed by its provider ID, so Meta retries are no-ops. On a storage failure it returns 503 so Meta retries.
- **Replies:** classified by the canonical `lib/responses/intent.ts` (TAKEN / NOT_YET / NEED_HELP / UNKNOWN) and recorded as a `PatientResponse` only when authorised:
  - **interactive buttons** carry a signed reference to one dose event of the *current* approved revision, whose consented patient's registered number must match the sender;
  - **free text** is linked only when exactly one valid reminder was prepared for that patient recently.
  - Everything else is stored as unmatched / needs clarification. UNKNOWN is never turned into taken or missed.
- **Statuses:** sent / delivered / read / failed are stored separately and never change adherence.
- **Privacy:** no message text or phone numbers are stored or logged (only a keyed hash).

**Deployment:** Cloud Run service `parchi-round3-webhook` (asia-south1, runtime identity `parchi-runtime@`). Secrets come from Secret Manager (`WHATSAPP_VERIFY_TOKEN`, `PARCHI_REMINDER_REF_SECRET`, and `META_APP_SECRET` once provided). Until `META_APP_SECRET` is added, POST returns 503 by design.

`scripts/webhook-cloud-check.ts` verifies a deployed revision end to end with synthetic data and a self-test secret, in a `test-*` namespace.

## Judge demo (≈ 3 minutes, keyless)

1. Open the **landing page** and scroll the six-step journey (≈30 s), then click **Experience Parchi** → the **dashboard** opens (3 synthetic patients, stats, worklist). Click **New Prescription**.
2. Choose **Asha Kumari**, tick **"Patient ne recording ke liye haan kaha"** (the mic is disabled until consent).
3. Click **Play sample dictation** (scripted text, labelled as such), then **Generate draft**.
4. On the review screen note: **red blockers** for doses that were never dictated (Parchi never infers dose from strength), a yellow warning for Azithromycin's missing food timing, and the "unverified draft" banner.
5. Click the **1 tablet** chip for both medicines, then **Confirm match** in each medicine's verification panel (see the source and the calculated total).
6. In **Correct by voice or text** click **Try sample correction** → preview *Azithromycin · Duration 3 days → 5 days* → **Apply change**. Only that cell changes, with a before/after highlight.
7. Tick the review checkbox → **Doctor Confirm & Sign**.
8. In **Medication reminders**, click **Enable reminders** (suggested 8:00 AM / 8:00 PM etc. — no time entry needed). See the **A5 PDF** (download/print), the **Patient Audio Instructions** script in Hindi/Marathi, and **Preview WhatsApp message** (*not sent*).
9. Go to **Follow-ups → Simulate Follow-up → press 2** → the patient moves to **Needs Attention** (no call placed).
10. Optional: on the confirmed prescription click **Edit (needs reconfirmation)** — the confirmation, PDF and audio disappear until it is signed again.

With keys configured, also try: dictating with the mic (ElevenLabs), a Devanagari transcript such as `बुखार है तीन दिन से पैरासिटामोल 650 दिन में तीन बार` (Gemini), a Devanagari correction `दिन में paracetamol 650 एक ही बार`, and **Generate Voice Message** after confirmation.

## Testing

```bash
npm run test:parser     # parser, Devanagari, Gemini post-processing, correction resolver, spoken-script checks (offline)
npm run test:data       # repository contract + approval/revision rules (in-memory, offline)
npm run test:medicine   # registry provenance, matching, dose extraction & quantity arithmetic (offline)
npm run test:form       # dosage-form recognition, provenance, clarification & form corrections (offline)
npm run test:webhook    # Meta webhook: verification, signatures, intents, linking, idempotency (offline; +Firestore)
npm run test:schedule   # reminder scheduling engine, idempotency, revisions & due-event processing (offline; +Firestore with PARCHI_TEST_FIRESTORE=1)
npx tsc --noEmit
npm run build
# live provider checks against a running server (need keys):
npx tsx scripts/gemini-live.ts http://localhost:3000
npx tsx scripts/correction-live.ts http://localhost:3000
npx tsx scripts/tts-live.ts http://localhost:3000 /tmp
# persistence against real Firestore (gcloud ADC; throwaway test-*/demo-*-check namespaces, deleted afterwards):
PARCHI_TEST_FIRESTORE=1 PARCHI_FIRESTORE_PROJECT_ID=<project> npm run test:data
npm run build && scripts/data-http-check.sh local
npm run build && PARCHI_FIRESTORE_PROJECT_ID=<project> scripts/data-http-check.sh firestore
```

CI (`.github/workflows/ci.yml`) runs the tests, type check and build, then `docker compose up --build -d` on a Linux runner with no `.env`, and verifies the app and keyless health endpoints — no repository secrets required.

## Public demo safety

- Paid endpoints are rate-limited per IP per minute and capped per day (in-memory, per instance), refuse cross-site browser requests, and enforce strict sizes (transcripts ≤ 3,000 chars, corrections ≤ 500, audio ≤ 2 min / 8 MB).
- Provider calls have timeouts and bounded retries (one model fallback chain; one compatibility retry).
- Server logs record only status codes and model names — never transcripts, medication details, audio or keys.
- Audio is never written to disk on the server; generated patient audio lives only in the browser.

## Limitations

- Prototype with **synthetic data only**; not validated for any clinical use; demo doctor identity is not a legal e-signature.
- No dose, allergy, contraindication or interaction checking — by design, clinical judgement stays with the doctor.
- Medicine registry is a small curated subset (31 generics, 45 Jan Aushadhi products, 14 verified brands) for identity verification only — not full Indian coverage; strengths not in it are kept as dictated and flagged "unverified".
- The keyless local parser understands romanised Hinglish; Devanagari dictation needs Gemini.
- Advice is spoken exactly as confirmed; romanised Hinglish advice may be mispronounced by the Marathi voice.
- Browser speech recognition and browser TTS depend on the device (many lack a Marathi voice — Parchi says so).
- Browser-only mode keeps data in `localStorage` / IndexedDB (no sync). Cloud mode uses one shared access code for a synthetic demo environment — not per-user accounts or roles; concurrent editing of the same draft is last-write-wins (confirmation itself is protected by the reviewed fingerprint).
- Generated patient audio stays on the device that created it; only its metadata is linked to the approved revision.
- Rate limits are per server instance, not global.
- Provider-backed WhatsApp and Twilio telephony require configured accounts and allow-listed synthetic test recipients. ElevenLabs two-way telephony is not live-verified.

## Safety & privacy notice

Parchi is a documentation aid. It records what the doctor says, highlights what is missing or unclear, and requires explicit doctor confirmation before any output is produced. It never diagnoses, selects treatments or prescribes. Use only synthetic patient data. When cloud features are enabled, synthetic transcripts and audio are sent to Google (Gemini) and ElevenLabs for processing; patient names and phone numbers are not sent to Gemini.
