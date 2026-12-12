#!/usr/bin/env bash
# Deploy Parchi to Cloud Run from source. Secrets come from Secret Manager (never baked into the image).
# Usage: PROJECT=my-proj PARCHI_PUBLIC_BASE_URL=https://... ./scripts/deploy-cloud-run.sh
# See docs/deploy-cloud-run.md for one-time setup (APIs + secrets).
set -euo pipefail

: "${PROJECT:?Set PROJECT (GCP project id)}"
REGION="${REGION:-asia-south1}"
SERVICE="${SERVICE:-parchi}"

# Secret Manager secrets (name == env var name). Must already exist; see docs.
SECRETS="DATABASE_URL=DATABASE_URL:latest,PARCHI_DOCTOR_PASSCODE=PARCHI_DOCTOR_PASSCODE:latest,PARCHI_SESSION_SECRET=PARCHI_SESSION_SECRET:latest,TWILIO_ACCOUNT_SID=TWILIO_ACCOUNT_SID:latest,TWILIO_AUTH_TOKEN=TWILIO_AUTH_TOKEN:latest,ELEVENLABS_API_KEY=ELEVENLABS_API_KEY:latest"
[ -n "${GEMINI_SECRET:-}" ] && SECRETS="$SECRETS,GEMINI_API_KEY=GEMINI_API_KEY:latest"

# Plain (non-secret) config. PARCHI_PUBLIC_BASE_URL must be the exact https origin Twilio calls.
# On the first deploy the URL is unknown: leave it unset, deploy, then rerun with it (script prints it).
ENV_VARS="PARCHI_CALLS_SKIP_SIGNATURE=false"
ENV_VARS="$ENV_VARS,PARCHI_ENABLE_CALLS=${PARCHI_ENABLE_CALLS:-true}"
ENV_VARS="$ENV_VARS,PARCHI_ENABLE_WHATSAPP=${PARCHI_ENABLE_WHATSAPP:-false}"
ENV_VARS="$ENV_VARS,PARCHI_ENABLE_ELEVENLABS=${PARCHI_ENABLE_ELEVENLABS:-true}"
ENV_VARS="$ENV_VARS,PARCHI_ENABLE_TTS=${PARCHI_ENABLE_TTS:-true}"
ENV_VARS="$ENV_VARS,PARCHI_ENABLE_AI=${PARCHI_ENABLE_AI:-false}"
[ -n "${PARCHI_PUBLIC_BASE_URL:-}" ] && ENV_VARS="$ENV_VARS,PARCHI_PUBLIC_BASE_URL=${PARCHI_PUBLIC_BASE_URL%/}"
[ -n "${TWILIO_VOICE_FROM:-}" ] && ENV_VARS="$ENV_VARS,TWILIO_VOICE_FROM=${TWILIO_VOICE_FROM}"
[ -n "${WHATSAPP_ALLOWED_NUMBERS:-}" ] && ENV_VARS="$ENV_VARS,WHATSAPP_ALLOWED_NUMBERS=${WHATSAPP_ALLOWED_NUMBERS}"
[ -n "${ELEVENLABS_TTS_VOICE_ID:-}" ] && ENV_VARS="$ENV_VARS,ELEVENLABS_TTS_VOICE_ID=${ELEVENLABS_TTS_VOICE_ID}"

# --source builds with the repo Dockerfile (NEXT_STANDALONE is set inside it) via Cloud Build.
# NOTE: values containing commas (e.g. WHATSAPP_ALLOWED_NUMBERS=a,b) need gcloud's ^@^ delimiter syntax.
gcloud run deploy "$SERVICE" \
  --project "$PROJECT" --region "$REGION" \
  --source . \
  --allow-unauthenticated \
  --port 3000 \
  --min-instances 0 --max-instances 3 \
  --set-secrets "$SECRETS" \
  --set-env-vars "$ENV_VARS"

URL="$(gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format 'value(status.url)')"
cat <<EOM

Deployed: $URL

Next steps:
  1. PARCHI_PUBLIC_BASE_URL is ${PARCHI_PUBLIC_BASE_URL:-NOT SET}. It must equal $URL exactly (no trailing slash).
     If not, rerun: PROJECT=$PROJECT PARCHI_PUBLIC_BASE_URL=$URL $0
  2. Run migrations once: DATABASE_URL='<neon url>' npm run db:migrate
  3. Log in at $URL/login, then GET $URL/api/health/db (needs the session cookie) -> {"ok":true}
  4. In Twilio, set voice/status webhooks to $URL/api/calls/... and place a test call.
  Full checklist: docs/deploy-cloud-run.md
EOM
