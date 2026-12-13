import "server-only";
import { isDbConfigured } from "../db/client";
import { PostgresBackend, parchiPool } from "../data/backends/postgres";
import { ParchiRepositories } from "../data/repository";

/**
 * Webhook configuration (server-only). Fails CLOSED: anything missing => GET 403 / POST 503.
 * The webhook does not use the doctor access code or session; it needs only Postgres + its own secrets.
 */
export function getWebhookConfig() {
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN?.trim() || null;
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim() || process.env.META_APP_SECRET?.trim() || null;
  const refSecret = process.env.PARCHI_REMINDER_REF_SECRET?.trim() || null;
  const environment = process.env.PARCHI_DATA_ENV?.trim() || "demo-synthetic";
  const postgres = process.env.PARCHI_DATA_MODE?.trim() === "postgres" && isDbConfigured() && /^(demo|test)-[a-z0-9-]{1,40}$/.test(environment);
  return {
    verifyToken: verifyToken && verifyToken.length >= 24 ? verifyToken : null,
    appSecret,
    refSecret: refSecret && refSecret.length >= 32 ? refSecret : null,
    postgres, environment,
  };
}

let repos: ParchiRepositories | null = null;
export function getWebhookRepositories(): ParchiRepositories | null {
  const c = getWebhookConfig();
  if (!c.postgres) return null;
  repos ??= new ParchiRepositories(new PostgresBackend(parchiPool(), c.environment));
  return repos;
}
