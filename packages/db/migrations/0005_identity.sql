-- 0005 — profiles, and the trigger that creates one.
--
-- The trigger exists because a profile row must exist BEFORE the first request
-- the new user makes. Creating it lazily on first read means every read path
-- carries an "if missing, create" branch, and those branches race: two
-- concurrent first requests both find nothing and both insert. hanko settled on
-- a SECURITY DEFINER trigger with ON CONFLICT DO NOTHING and it has not needed
-- revisiting.

CREATE TABLE public.profiles (
  -- Not a foreign key in Drizzle's model: the reference is cross-schema
  -- (auth.users) and lives only here.
  id           uuid PRIMARY KEY,
  display_name text,
  avatar_url   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- ON DELETE CASCADE: deleting the auth user removes the profile, and 0006's
-- user tables cascade from here. That chain is what makes a UK GDPR erasure
-- request a single DELETE rather than a checklist somebody maintains by hand
-- (docs/LEGAL.md §5 — "must be implementable, not aspirational").
--
-- Content rows are ours and are unaffected, which is also what §5 says.
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_id_auth_users_fk
  FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE TRIGGER profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- SECURITY DEFINER so it can insert regardless of the caller's role — at signup
-- time there is no authenticated session yet, so the caller has no rights to
-- the row being created for them.
--
-- `SET search_path = ''` and fully-qualified names: without it, a schema earlier
-- on the search path could shadow `public.profiles` and capture the insert.
-- Mandatory on any DEFINER function.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(
      NEW.raw_user_meta_data ->> 'display_name',
      NEW.raw_user_meta_data ->> 'full_name',
      NEW.raw_user_meta_data ->> 'name',
      split_part(NEW.email, '@', 1)
    ),
    NEW.raw_user_meta_data ->> 'avatar_url'
  )
  -- Signup is retried by clients more often than is comfortable, and a
  -- duplicate here would surface as a failed signup for a user who is, in fact,
  -- signed up.
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- Closes the /rest/v1/rpc/handle_new_user surface. Does NOT disable the trigger:
-- triggers fire with the table owner's rights independently of EXECUTE.
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
