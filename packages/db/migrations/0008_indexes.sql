-- 0008 — serving indexes and the review queue.
--
-- Plain CREATE INDEX, not CONCURRENTLY: the migration runner applies everything
-- in one transaction and CONCURRENTLY cannot run inside one. That is the right
-- trade at Stage 0 against an empty database. Any index added once real data
-- exists must be applied out-of-band, and this note is the reminder.

-- ═════════════════════════════════════════════════════════════════════════════
-- Serving path — every one of these is scoped to `approved`.
--
-- Partial indexes, because the serving path NEVER reads anything else (the RLS
-- policies in 0007 make sure of it). Staged and rejected rows accumulate for
-- the provenance trail and would otherwise bloat every index they appear in
-- while never being read through it.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE INDEX lessons_serving_idx
  ON public.lessons (topic_id, course_version)
  WHERE review_status = 'approved';

CREATE INDEX flashcards_serving_idx
  ON public.flashcards (topic_id, course_version)
  WHERE review_status = 'approved';

-- Exam simulation samples by objective and difficulty to hit the published
-- domain weights (23/20/19/14/24 for N10-009). This is the index that makes a
-- 90-question exam assembly one pass rather than five.
CREATE INDEX questions_sampling_idx
  ON public.questions (objective_id, difficulty, kind)
  WHERE review_status = 'approved';

CREATE INDEX questions_serving_topic_idx
  ON public.questions (topic_id)
  WHERE review_status = 'approved';

-- The tutor's only retrieval, once per session. Already covered by the unique
-- index in 0003 (tutor_cards_one_approved_per_topic), so nothing further here —
-- noted explicitly so nobody adds a redundant one.

CREATE INDEX hint_ladders_serving_idx
  ON public.hint_ladders (question_id, misconception_id)
  WHERE review_status = 'approved';

-- The DIAGNOSE phase loads the candidate vocabulary for an objective, plus the
-- global rows (objective_id IS NULL), on every diagnosis.
CREATE INDEX misconceptions_serving_idx
  ON public.misconceptions (objective_id)
  WHERE review_status = 'approved';

-- ═════════════════════════════════════════════════════════════════════════════
-- The review queue.
--
-- Human review is the bottleneck of the entire business — ~1,200 items per
-- cert, ~14 hours, and Domain 1 alone is ~3 hours of real reading before
-- anything can be promoted. The queue read happens constantly during that work
-- and it is the one query a founder waits on personally.
--
-- Partial on `staged` and ordered by creation, so the index holds only the work
-- that is actually outstanding and shrinks as the queue is cleared.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE INDEX lessons_review_queue_idx
  ON public.lessons (created_at) WHERE review_status = 'staged';
CREATE INDEX flashcards_review_queue_idx
  ON public.flashcards (created_at) WHERE review_status = 'staged';
CREATE INDEX questions_review_queue_idx
  ON public.questions (created_at) WHERE review_status = 'staged';
CREATE INDEX tutor_cards_review_queue_idx
  ON public.tutor_cards (created_at) WHERE review_status = 'staged';
CREATE INDEX hint_ladders_review_queue_idx
  ON public.hint_ladders (created_at) WHERE review_status = 'staged';
CREATE INDEX misconceptions_review_queue_idx
  ON public.misconceptions (created_at) WHERE review_status = 'staged';

-- ═════════════════════════════════════════════════════════════════════════════
-- Operational views.
--
-- SECURITY INVOKER so they cannot be used to read around RLS. The default for
-- views in PG15+ is INVOKER; stated explicitly because it was DEFINER before
-- PG15 and a view is the classic accidental RLS bypass.
-- ═════════════════════════════════════════════════════════════════════════════

-- Domain weights that do not total 100 would silently skew every practice exam
-- for that course, and would do it in a way that looks like a content problem
-- rather than a data-entry one. Cheap to check, nearly impossible to spot by
-- reading rows.
CREATE VIEW public.course_weight_check
WITH (security_invoker = true) AS
  SELECT
    c.id   AS course_id,
    c.slug,
    c.status,
    sum(d.weight_pct) AS total_weight_pct,
    sum(d.weight_pct) = 100 AS weights_ok
  FROM public.courses c
  JOIN public.domains d ON d.course_id = c.id
  GROUP BY c.id, c.slug, c.status;

-- What has been spent, per job. The question hanko could not answer.
CREATE VIEW public.job_cost_summary
WITH (security_invoker = true) AS
  SELECT
    job,
    mode,
    count(*)                          AS runs,
    count(*) FILTER (WHERE ok)        AS ok_runs,
    count(*) FILTER (WHERE ok IS NULL) AS unfinished_runs,
    sum(input_tokens)                 AS input_tokens,
    sum(output_tokens)                AS output_tokens,
    round(sum(cost_usd), 4)           AS cost_usd,
    max(started_at)                   AS last_run_at
  FROM public.job_runs
  GROUP BY job, mode;

REVOKE ALL ON public.course_weight_check FROM anon, authenticated;
REVOKE ALL ON public.job_cost_summary    FROM anon, authenticated;
