-- 0001 — extensions, and the grants posture, BEFORE any table exists.
--
-- ── Why this migration is first ──────────────────────────────────────────────
-- Supabase's default privileges grant `anon` and `authenticated` ALL
-- (arwdDxtm) on every table the `postgres` role creates. Left alone, RLS
-- becomes the SOLE gate on every table in the database: one accidentally
-- permissive policy, one table where somebody forgets `ENABLE ROW LEVEL
-- SECURITY`, or one toggle in the Supabase UI, and the public anon key can read
-- and write it.
--
-- hanko discovered this the hard way, mid-flight, with ~28 tables already
-- live, and needed a three-migration retrofit (0006, 0038, 0039) to walk it
-- back — a census of every table, a per-table REVOKE list that had to be kept
-- current by hand, and a root-cause fix that should have been the first thing
-- in the database.
--
-- Here it IS the first thing in the database. The ALTER DEFAULT PRIVILEGES in
-- §3 is the load-bearing statement: it means every table created by every
-- future migration starts with NO client privileges at all, and has to be
-- granted them explicitly in 0007. Forgetting to grant fails closed. Forgetting
-- to revoke — the mistake hanko made — is no longer possible.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Extensions
-- ─────────────────────────────────────────────────────────────────────────────

-- gen_random_uuid(). On PG13+ this is in core, but Supabase projects vary and
-- the schema's every primary key depends on it.
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Sweep whatever already exists.
--
-- On a fresh project this is a no-op. It is here so that running the migration
-- set against a project that has been poked at through the Supabase UI produces
-- the same posture as running it against an empty one.
-- ─────────────────────────────────────────────────────────────────────────────

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. The root cause. New tables must not inherit client privileges.
--
-- This is what §7 of the plan verifies by creating a throwaway table and
-- confirming `anon` has no privileges on it BY DEFAULT.
--
-- Scoped `FOR ROLE postgres` because that is the role migrations run as, and
-- therefore the role that creates every table we own.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM authenticated;

-- Functions default to EXECUTE for PUBLIC, which is how Supabase's linter ends
-- up flagging every SECURITY DEFINER trigger function as RPC-exposed. Revoking
-- EXECUTE does not disable a trigger — triggers fire with the table owner's
-- rights regardless — it only closes the /rest/v1/rpc/* surface.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Schema usage.
--
-- Both roles keep USAGE on `public` — without it PostgREST cannot resolve a
-- table name well enough to be told it may not read it, and auth itself breaks.
-- USAGE alone conveys no access to any object.
--
-- CREATE is removed: neither client role has any business making objects.
-- ─────────────────────────────────────────────────────────────────────────────

GRANT USAGE ON SCHEMA public TO anon, authenticated;
REVOKE CREATE ON SCHEMA public FROM anon, authenticated;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Shared trigger function: keep updated_at honest.
--
-- Defined here because 0002 onward all use it. Not SECURITY DEFINER — it needs
-- no privileges beyond the caller's, and a DEFINER function that does not need
-- to be one is just a larger attack surface.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
