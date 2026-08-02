/**
 * Runtime database client.
 *
 * Connects through Supabase's transaction pooler on :6543, so prepared
 * statements MUST be disabled. Supavisor in transaction mode hands each
 * statement whatever backend connection is free, and a prepared statement named
 * on one backend does not exist on the next — the symptom is an intermittent
 * `prepared statement "s1" does not exist` under concurrency that does not
 * reproduce locally against a direct connection.
 *
 * Migrations use a separate DIRECT connection on :5432 (see migrate.ts). That
 * split is not optional: DDL wants a session, and the pooler will not give it
 * one.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema.js";

export type Database = ReturnType<typeof createDb>;

export interface DbOptions {
  /** Defaults to `DATABASE_URL`. */
  url?: string;
  max?: number;
}

export function createClient(opts: DbOptions = {}) {
  const url = opts.url ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");

  return postgres(url, {
    // Non-negotiable on the :6543 pooler. See the module comment.
    prepare: false,
    max: opts.max ?? 5,
    // Supabase's "Enforce SSL" setting rejects plaintext connections outright.
    // "require" encrypts without demanding a CA certificate.
    ssl: "require",
    idle_timeout: 20,
    connect_timeout: 10,
    // Retire connections before the pooler does. Supavisor recycles server-side
    // connections on its own schedule, and reusing a handle it has already
    // dropped surfaces as an intermittent failed query with no SQL fault.
    max_lifetime: 60 * 30,
  });
}

/**
 * Cached on globalThis in dev. Next's hot reload re-evaluates modules on every
 * edit, and a fresh `postgres()` per reload leaks connections until the pooler's
 * client cap is hit.
 */
const globalForDb = globalThis as unknown as {
  throughlinePg?: ReturnType<typeof postgres>;
};

export function createDb(opts: DbOptions = {}) {
  const client = globalForDb.throughlinePg ?? createClient(opts);
  if (process.env.NODE_ENV !== "production") globalForDb.throughlinePg = client;
  return drizzle(client, { schema });
}
