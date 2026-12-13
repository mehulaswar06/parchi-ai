-- Caregivers per patient (parchi-ai-whn). Additive and idempotent; hand-written (this repo has no migration runner:
-- apply once with `psql "$POSTGRES_DB_URL" -f drizzle/0002_caregivers.sql`).
-- No new WhatsApp/audio tables: patient requests are logged in access_events (call_sid = "wa_in_<provider message id>",
-- type = wa_request | wa_request_served | ...), and approved_audio already holds versioned clips pinned to script_sha256.
CREATE TABLE IF NOT EXISTS caregivers (
  id text PRIMARY KEY,
  patient_id text NOT NULL,
  name text NOT NULL,
  relationship text NOT NULL,
  phone text NOT NULL,
  consent boolean NOT NULL DEFAULT false,
  consent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz
);
CREATE INDEX IF NOT EXISTS caregivers_patient_idx ON caregivers (patient_id);
