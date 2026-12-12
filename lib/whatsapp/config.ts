import "server-only";
import { FirestoreBackend, firestoreClient } from "../data/backends/firestore";
import { ParchiRepositories } from "../data/repository";

/**
 * Webhook configuration (server-only). Fails CLOSED: anything missing => GET 403 / POST 503.
 * The webhook does not use the doctor access code or session; it needs only Firestore + its own secrets.
 */
export function getWebhookConfig() {
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN?.trim() || null;
  const appSecret = process.env.META_APP_SECRET?.trim() || null;
  const refSecret = process.env.PARCHI_REMINDER_REF_SECRET?.trim() || null;
  const projectId = (process.env.PARCHI_FIRESTORE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || "").trim();
  const environment = process.env.PARCHI_DATA_ENV?.trim() || "demo-synthetic";
  const firestore = process.env.PARCHI_DATA_MODE?.trim() === "firestore" && !!projectId && /^(demo|test)-[a-z0-9-]{1,40}$/.test(environment);
  return {
    verifyToken: verifyToken && verifyToken.length >= 24 ? verifyToken : null,
    appSecret,
    refSecret: refSecret && refSecret.length >= 32 ? refSecret : null,
    firestore, projectId, environment,
  };
}

let repos: ParchiRepositories | null = null;
export function getWebhookRepositories(): ParchiRepositories | null {
  const c = getWebhookConfig();
  if (!c.firestore) return null;
  repos ??= new ParchiRepositories(new FirestoreBackend(firestoreClient(c.projectId, process.env.PARCHI_FIRESTORE_DATABASE?.trim() || "(default)"), c.environment));
  return repos;
}
