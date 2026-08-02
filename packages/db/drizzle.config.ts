import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

// drizzle-kit runs outside any framework, so load env explicitly.
config({ path: [".env", "../../.env"], quiet: true });

/**
 * drizzle-kit is used ONLY for `studio` and for `generate --custom` scaffolding.
 * It is NOT the migration authority: `packages/db/src/migrate.ts` owns the
 * `_migrations` ledger and applies hand-written SQL from `./migrations`.
 *
 * The reason is that most of this schema's security lives in grants, RLS
 * policies and CHECK constraints, none of which a drizzle-kit diff can see. A
 * generated migration would silently drop them, and `drizzle-kit push` would
 * cheerfully offer to "fix" the divergence by removing the policies.
 *
 * Never run `drizzle-kit push` against any database.
 */
export default defineConfig({
  schema: "./src/schema.ts",
  out: "./migrations",
  dialect: "postgresql",
  // The DIRECT connection (:5432), never the pooler.
  dbCredentials: { url: process.env.DATABASE_URL_DIRECT! },
  verbose: true,
  strict: true,
});
