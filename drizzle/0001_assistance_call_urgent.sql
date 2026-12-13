-- Assistance queue (parchi-ai-e51): link a help request to the call that raised it and flag emergency phrases. Additive and idempotent.
ALTER TABLE assistance_requests ADD COLUMN IF NOT EXISTS call_key text;
ALTER TABLE assistance_requests ADD COLUMN IF NOT EXISTS urgent boolean NOT NULL DEFAULT false;
ALTER TABLE assistance_requests ADD COLUMN IF NOT EXISTS urgent_terms text;
CREATE INDEX IF NOT EXISTS assistance_requests_open_idx ON assistance_requests (status, urgent, created_at);
