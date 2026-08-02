/**
 * Direct (:5432 session) connection.
 *
 * Used by migrations, by the security-verification harness (which needs
 * `SET LOCAL ROLE` to stick for the duration of a transaction — impossible
 * through a transaction pooler), and by content jobs, which are long-running
 * batch processes rather than request handlers and benefit from a session.
 */
import postgres from "postgres";

export interface DirectOptions {
  max?: number;
  /** Session statement_timeout in ms. `0` disables it — correct for migrations
   *  and index builds, wrong for anything a user is waiting on. */
  statementTimeoutMs?: number;
}

export function directClient(opts: DirectOptions = {}) {
  const url = process.env.DATABASE_URL_DIRECT;
  if (!url) {
    throw new Error(
      "DATABASE_URL_DIRECT is not set. Migrations and job runs use the DIRECT " +
        ":5432 connection, not the :6543 pooler — see .env.example.",
    );
  }
  return postgres(url, {
    max: opts.max ?? 1,
    prepare: false,
    ssl: "require",
    connect_timeout: 30,
    idle_timeout: 0,
  });
}
