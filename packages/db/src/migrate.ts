/**
 * Migration runner.
 *
 * Ported in spirit from hanko's `scripts/migrate.ts`, which existed because
 * `drizzle-kit migrate` swallows the failing statement's Postgres error — a
 * failed deploy there printed a spinner and `exit 1` and nothing else. This one
 * goes further and owns the ledger too, because the SQL is hand-written rather
 * than generated: grants, policies and CHECK constraints are not expressible in
 * a drizzle-kit diff, so there is nothing for drizzle-kit's journal to be the
 * authority on.
 *
 *   npm run db:migrate:dry     list pending, apply nothing
 *   npm run db:migrate         apply pending, in ONE transaction
 *
 * Properties:
 *   • ONE transaction for ALL pending files. A partial apply is impossible; a
 *     failure leaves the database exactly as it was.
 *   • Checksums. An already-applied file that has since been edited is a hard
 *     error, not a silent skip — the database and the repository disagreeing
 *     about what a migration says is the worst possible state to be in.
 *   • Advisory lock. Two runners cannot race.
 *   • The real error — code, detail, position, file — on stderr.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { config } from "dotenv";
import type { Sql } from "postgres";

import { directClient } from "./direct.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(HERE, "..", "migrations");

/** Arbitrary but fixed. Any other runner using the same key blocks on this one. */
const ADVISORY_LOCK_KEY = 8_251_090_001;

interface MigrationFile {
  name: string;
  sql: string;
  checksum: string;
}

async function loadMigrations(): Promise<MigrationFile[]> {
  const entries = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();

  const files: MigrationFile[] = [];
  for (const name of entries) {
    const sql = await readFile(join(MIGRATIONS_DIR, name), "utf8");
    files.push({
      name,
      sql,
      checksum: createHash("sha256").update(sql).digest("hex"),
    });
  }
  return files;
}

async function ensureLedger(sql: Sql): Promise<void> {
  // Not itself a migration: it is the thing that records migrations, so it has
  // to exist before the first one runs.
  await sql`
    CREATE TABLE IF NOT EXISTS public._migrations (
      name        text PRIMARY KEY,
      checksum    text NOT NULL,
      applied_at  timestamptz NOT NULL DEFAULT now()
    )
  `;
  // The ledger is nobody's business but the migration runner's.
  await sql`REVOKE ALL ON TABLE public._migrations FROM anon, authenticated`;
}

async function main(): Promise<void> {
  config({ path: [".env", "../.env", "../../.env"], quiet: true });

  const dry = process.argv.includes("--dry");
  const files = await loadMigrations();

  if (files.length === 0) {
    console.log("[migrate] no migration files found in", MIGRATIONS_DIR);
    return;
  }

  const sql = directClient({ max: 1 });

  try {
    await ensureLedger(sql);

    const applied = await sql<{ name: string; checksum: string }[]>`
      SELECT name, checksum FROM public._migrations
    `;
    const appliedByName = new Map(applied.map((r) => [r.name, r.checksum]));

    // Drift check first. A file that has already been applied and has since
    // changed means the database and the repository disagree about what that
    // migration says, and every subsequent decision made on the assumption they
    // agree is unsound. Refuse rather than guess.
    const drifted = files.filter(
      (f) => appliedByName.has(f.name) && appliedByName.get(f.name) !== f.checksum,
    );
    if (drifted.length > 0) {
      console.error("[migrate] REFUSING TO RUN — applied migrations have been edited:");
      for (const f of drifted) {
        console.error(`  ${f.name}`);
        console.error(`    in database: ${appliedByName.get(f.name)}`);
        console.error(`    on disk:     ${f.checksum}`);
      }
      console.error(
        "\n  Migrations are append-only. Revert the edit and add a new numbered file instead.",
      );
      process.exitCode = 1;
      return;
    }

    const pending = files.filter((f) => !appliedByName.has(f.name));

    console.log(
      `[migrate] ${files.length} file(s), ${applied.length} applied, ${pending.length} pending`,
    );

    if (pending.length === 0) {
      console.log("[migrate] up to date — nothing to do");
      return;
    }

    for (const f of pending) console.log(`  pending: ${f.name}`);

    if (dry) {
      console.log("[migrate] --dry — nothing applied");
      return;
    }

    // Serialise runners. Released automatically when the session ends.
    const [lock] = await sql<{ locked: boolean }[]>`
      SELECT pg_try_advisory_lock(${ADVISORY_LOCK_KEY}) AS locked
    `;
    if (!lock?.locked) {
      throw new Error("another migration run holds the advisory lock — retry when it finishes");
    }

    // Backfills and index builds can outlive a conservative role-level
    // statement_timeout. Migrations own the database for their duration anyway.
    await sql`SET statement_timeout = 0`;

    let current = "";
    try {
      await sql.begin(async (tx) => {
        for (const f of pending) {
          current = f.name;
          console.log(`[migrate] applying ${f.name}`);
          // `.simple()` uses the simple query protocol, which is what allows
          // more than one statement per file. It also means no bind parameters,
          // which migrations do not need.
          await tx.unsafe(f.sql).simple();
          await tx`
            INSERT INTO public._migrations (name, checksum)
            VALUES (${f.name}, ${f.checksum})
          `;
        }
      });
    } catch (error) {
      console.error(`[migrate] FAILED in ${current} — nothing was committed (one transaction)`);
      const e = error as {
        message?: string;
        code?: string;
        detail?: string;
        hint?: string;
        position?: string;
        where?: string;
      };
      if (e.code) console.error(`  code:     ${e.code}`);
      if (e.message) console.error(`  message:  ${e.message}`);
      if (e.detail) console.error(`  detail:   ${e.detail}`);
      if (e.hint) console.error(`  hint:     ${e.hint}`);
      if (e.position) console.error(`  position: ${e.position}`);
      if (e.where) console.error(`  where:    ${e.where}`);
      if (!e.code && !e.message) console.error(error);
      throw error;
    }

    console.log(`[migrate] applied ${pending.length} migration(s)`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((error) => {
  // Rethrown after the detailed report above, or something unexpected. Either
  // way the process must not exit 0.
  if (!process.exitCode) process.exitCode = 1;
  if (!(error as { code?: string }).code) console.error(error);
});
