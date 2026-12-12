import "server-only";
import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

/** Postgres URL: POSTGRES_DB_URL (preferred), or DATABASE_URL. */
export const dbUrl = () => process.env.POSTGRES_DB_URL || process.env.DATABASE_URL || "";
export const isDbConfigured = () => Boolean(dbUrl());

let db: ReturnType<typeof create> | null = null;
function create(url: string) {
  return drizzle(neon(url), { schema });
}

/** Lazy: the app boots (keyless demo) without POSTGRES_DB_URL; only callers of getDb() need it. */
export function getDb() {
  if (db) return db;
  const url = dbUrl();
  if (!url) throw new Error("POSTGRES_DB_URL is not set");
  db = create(url);
  return db;
}
