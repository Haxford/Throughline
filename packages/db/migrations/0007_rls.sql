-- 0007 — Row Level Security on every table, and the grants that go with it.
--
-- ── Two independent gates, both of which must allow ──────────────────────────
-- GRANTS say what a role may reach at all. POLICIES say which rows it may see.
-- Postgres requires both, and this migration sets both deliberately:
--
--   • Grants are the CURRENT reachable surface. Today the app writes nothing
--     through PostgREST — every write goes through the server on the postgres
--     role — so `authenticated` gets SELECT and essentially nothing else.
--   • Policies are the CEILING. They are written as if the client did have
--     write access, so that the day a direct client path is added, the rules
--     are already correct rather than being invented in a hurry.
--
-- Relying on grants alone would break the moment someone adds a client write.
-- Relying on policies alone is what left hanko with RLS as the sole gate on ~28
-- tables. Neither is sufficient; both are cheap.
--
-- ── The (SELECT auth.uid()) wrapper ──────────────────────────────────────────
-- Written `(SELECT auth.uid()) = user_id`, never `auth.uid() = user_id`. The
-- subquery form is evaluated once as an InitPlan and reused; the bare call is a
-- volatile function the planner re-evaluates PER ROW. On a table the size
-- card_reviews will become, that difference is a sequential scan calling a
-- function a hundred thousand times versus calling it once.
--
-- ── USING vs WITH CHECK ──────────────────────────────────────────────────────
-- USING filters rows that already exist (SELECT, UPDATE's read half, DELETE).
-- WITH CHECK validates rows being written (INSERT, UPDATE's write half).
-- An UPDATE policy with only USING lets a user take a row they own and hand it
-- to someone else. Both halves are always written out.

-- ═════════════════════════════════════════════════════════════════════════════
-- Content spine — readable, scoped to published courses
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.courses    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.domains    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.objectives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.topics     ENABLE ROW LEVEL SECURITY;

-- The catalogue. `anon` too: a signed-out visitor needs to see what we sell.
-- Draft and superseded courses stay invisible — a half-built CCNA appearing on
-- the pricing page is a consumer-protection problem, not a cosmetic one.
CREATE POLICY courses_select_live ON public.courses
  FOR SELECT TO anon, authenticated
  USING (status = 'live');

-- Structure below the course is for signed-in learners only, and only for live
-- courses. The EXISTS chain costs nothing: these four tables hold hundreds of
-- rows, not millions.
CREATE POLICY domains_select_live ON public.domains
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.courses c
     WHERE c.id = domains.course_id AND c.status = 'live'
  ));

CREATE POLICY objectives_select_live ON public.objectives
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.domains d
      JOIN public.courses c ON c.id = d.course_id
     WHERE d.id = objectives.domain_id AND c.status = 'live'
  ));

CREATE POLICY topics_select_live ON public.topics
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.objectives o
      JOIN public.domains d ON d.id = o.domain_id
      JOIN public.courses c ON c.id = d.course_id
     WHERE o.id = topics.objective_id AND c.status = 'live'
  ));

GRANT SELECT ON public.courses TO anon, authenticated;
GRANT SELECT ON public.domains, public.objectives, public.topics TO authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- Artefacts — approved only. This is the safety property.
--
-- Unapproved content is unreachable through the API even by application bug,
-- because the predicate is in the policy rather than in a WHERE clause someone
-- has to remember to write. Combined with `review_status` defaulting to
-- 'staged' in 0003, it means generation CANNOT produce serveable content — the
-- three-mode harness's central claim, enforced by the database rather than by
-- the harness asserting it about itself.
--
-- No INSERT/UPDATE/DELETE policies at all: content is written exclusively by
-- jobs on the postgres role, which owns these tables and therefore bypasses
-- RLS. A missing policy denies, so this is fail-closed.
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.lessons        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flashcards     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tutor_cards    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hint_ladders   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.misconceptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY lessons_select_approved ON public.lessons
  FOR SELECT TO authenticated
  USING (review_status = 'approved');

CREATE POLICY flashcards_select_approved ON public.flashcards
  FOR SELECT TO authenticated
  USING (review_status = 'approved');

CREATE POLICY questions_select_approved ON public.questions
  FOR SELECT TO authenticated
  USING (review_status = 'approved');

CREATE POLICY tutor_cards_select_approved ON public.tutor_cards
  FOR SELECT TO authenticated
  USING (review_status = 'approved');

CREATE POLICY hint_ladders_select_approved ON public.hint_ladders
  FOR SELECT TO authenticated
  USING (review_status = 'approved');

CREATE POLICY misconceptions_select_approved ON public.misconceptions
  FOR SELECT TO authenticated
  USING (review_status = 'approved');

GRANT SELECT ON
  public.lessons, public.flashcards, public.questions,
  public.tutor_cards, public.hint_ladders, public.misconceptions
TO authenticated;

-- `questions.correct_keys` is deliberately NOT column-revoked.
--
-- It is tempting, but a client that can read the question can read the answer
-- regardless of grants once the answer is needed for marking, and pretending
-- otherwise would produce a false sense of security. Marking happens
-- server-side; the grant here exists so review tooling and server reads work
-- through one path. If client-side marking is ever added, revisit this line.

-- ═════════════════════════════════════════════════════════════════════════════
-- Jobs and provenance — operational data. No client role has any business here.
--
-- RLS enabled with ZERO policies: the table is then deny-all for every role
-- except its owner. Belt (no grants) and braces (no policies).
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.job_runs           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_provenance ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.job_runs           FROM anon, authenticated;
REVOKE ALL ON public.content_provenance FROM anon, authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- Identity
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = id);

CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);

-- No INSERT policy: rows are created by handle_new_user() (0005).
-- No DELETE policy: rows are removed by the auth.users cascade.

REVOKE ALL ON public.profiles FROM anon, authenticated;
GRANT SELECT ON public.profiles TO authenticated;

-- Column-level UPDATE grant, learned directly from hanko's migration 0006.
--
-- The RLS policy above scopes WHICH ROW a user may update — their own. It says
-- nothing about WHICH COLUMNS. hanko shipped with a row-scoped update policy
-- and no column grant, which left `plan` and the Stripe linkage columns
-- writable through the public REST API by the row's owner: self-upgrade to
-- premium, one PATCH away.
--
-- There are no billing columns on profiles TODAY. Entitlements land at Stage 4
-- and this is the table they will be tempted onto. Setting the column list now
-- means the safe default is already in place when that happens, instead of
-- being a thing someone has to notice.
GRANT UPDATE (display_name, avatar_url) ON public.profiles TO authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- Learner model — owner-only, every table, every verb.
--
-- Policies are written in full (the ceiling). Grants stay read-only (the
-- current surface), because every write goes through the server on the postgres
-- role today.
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.enrollments       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.card_reviews      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.topic_state       ENABLE ROW LEVEL SECURITY;

-- enrollments
CREATE POLICY enrollments_select_own ON public.enrollments
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY enrollments_insert_own ON public.enrollments
  FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY enrollments_update_own ON public.enrollments
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY enrollments_delete_own ON public.enrollments
  FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

-- card_reviews
CREATE POLICY card_reviews_select_own ON public.card_reviews
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY card_reviews_insert_own ON public.card_reviews
  FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY card_reviews_update_own ON public.card_reviews
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY card_reviews_delete_own ON public.card_reviews
  FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

-- question_attempts. No UPDATE or DELETE policy, by design: an attempt is a
-- historical fact. A learner who could edit their own attempt history could
-- edit their own readiness estimate, which makes the estimate meaningless.
CREATE POLICY question_attempts_select_own ON public.question_attempts
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY question_attempts_insert_own ON public.question_attempts
  FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);

-- topic_state
CREATE POLICY topic_state_select_own ON public.topic_state
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY topic_state_insert_own ON public.topic_state
  FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY topic_state_update_own ON public.topic_state
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

REVOKE ALL ON
  public.enrollments, public.card_reviews,
  public.question_attempts, public.topic_state
FROM anon, authenticated;

GRANT SELECT ON
  public.enrollments, public.card_reviews,
  public.question_attempts, public.topic_state
TO authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- Final sweep.
--
-- 0001's ALTER DEFAULT PRIVILEGES should have made this a no-op for everything
-- created in 0002–0006, and running it should therefore change nothing. It runs
-- anyway: if it ever DOES revoke something, 0001's defaults did not hold, and
-- that is worth finding out from an audit of this file rather than from an
-- incident.
--
-- Ordering matters — the explicit GRANTs above are re-applied after it.
-- ═════════════════════════════════════════════════════════════════════════════

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON TABLE public._migrations FROM anon, authenticated;
ALTER TABLE public._migrations ENABLE ROW LEVEL SECURITY;
