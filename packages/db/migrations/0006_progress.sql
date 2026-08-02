-- 0006 — the learner model. Defined now, first written at Stage 1.
--
-- Defined now rather than later because RLS and the grants posture want to be
-- established in one pass, and because the shape of these four tables is
-- already known — unlike the tutor tables, which are deliberately deferred to
-- Stage 2 (see the bottom of packages/db/src/schema.ts).

CREATE TYPE public.enrollment_status AS ENUM ('active', 'paused', 'completed');
CREATE TYPE public.fsrs_state        AS ENUM ('new', 'learning', 'review', 'relearning');

-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.enrollments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id        uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  status           public.enrollment_status NOT NULL DEFAULT 'active',
  target_exam_date timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT enrollments_user_course_key UNIQUE (user_id, course_id)
);

CREATE TRIGGER enrollments_set_updated_at
  BEFORE UPDATE ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- card_reviews — FSRS scheduling state, one row per (user, flashcard).
--
-- Keyed on the FLASHCARD and deliberately not on the enrollment.
--
-- Cross-course progress (docs/PRD.md §5.4) requires that someone who learned
-- the OSI model for Network+ carries that scheduling state into CCNA rather
-- than restarting from zero. That compounding is the single strongest argument
-- for a subscription over a one-off purchase, and it is only possible because
-- the content model is course-agnostic. Keying this table on enrollment would
-- have been the obvious choice and would have quietly destroyed it.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.card_reviews (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  flashcard_id uuid NOT NULL REFERENCES public.flashcards(id) ON DELETE CASCADE,
  state        public.fsrs_state NOT NULL DEFAULT 'new',
  -- FSRS memory state. real (float4) is ample — FSRS is not meaningfully
  -- precise beyond a few significant figures, and these are per-card-per-user
  -- rows that will be the largest table in the database.
  stability    real,
  difficulty   real,
  due_at       timestamptz NOT NULL DEFAULT now(),
  reps         integer NOT NULL DEFAULT 0,
  lapses       integer NOT NULL DEFAULT 0,
  last_review  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT card_reviews_user_flashcard_key UNIQUE (user_id, flashcard_id),
  CONSTRAINT card_reviews_counts_nonneg CHECK (reps >= 0 AND lapses >= 0),
  CONSTRAINT card_reviews_lapses_lte_reps CHECK (lapses <= reps)
);

-- The due-queue read: "what does this user owe me right now?" Every session
-- starts with it.
CREATE INDEX card_reviews_user_due_idx ON public.card_reviews (user_id, due_at);

CREATE TRIGGER card_reviews_set_updated_at
  BEFORE UPDATE ON public.card_reviews
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.question_attempts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  question_id      uuid NOT NULL,
  -- Denormalised for the weak-area report, which aggregates by objective and
  -- would otherwise join through questions → topics on every read. Held honest
  -- by the composite FK below, exactly as in 0003.
  objective_id     uuid NOT NULL,
  selected_keys    text[] NOT NULL,
  correct          boolean NOT NULL,
  ms_elapsed       integer,
  -- Set when a tutor session diagnosed this attempt. The link between "got it
  -- wrong" and "here is why" — and the raw material for checking whether the
  -- misconception vocabulary actually covers what learners get wrong, which is
  -- the only way to find out that it doesn't.
  misconception_id uuid REFERENCES public.misconceptions(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT question_attempts_question_objective_fk
    FOREIGN KEY (question_id, objective_id)
    REFERENCES public.questions (id, objective_id) ON DELETE CASCADE,
  CONSTRAINT question_attempts_ms_nonneg CHECK (ms_elapsed IS NULL OR ms_elapsed >= 0)
);

CREATE INDEX question_attempts_user_created_idx   ON public.question_attempts (user_id, created_at DESC);
CREATE INDEX question_attempts_user_objective_idx ON public.question_attempts (user_id, objective_id);

-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.topic_state (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  topic_id     uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  -- 0.0000–1.0000. An ESTIMATE. We have no IRT calibration and will not pretend
  -- to (docs/PRD.md §5.3), so everywhere this surfaces it is labelled estimated
  -- — which is a consumer-protection matter, not a wording preference
  -- (docs/LEGAL.md §3).
  mastery      numeric(5,4) NOT NULL DEFAULT 0,
  attempts     integer NOT NULL DEFAULT 0,
  correct      integer NOT NULL DEFAULT 0,
  last_seen_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT topic_state_user_topic_key UNIQUE (user_id, topic_id),
  CONSTRAINT topic_state_mastery_range CHECK (mastery >= 0 AND mastery <= 1),
  CONSTRAINT topic_state_counts CHECK (attempts >= 0 AND correct >= 0 AND correct <= attempts)
);

CREATE TRIGGER topic_state_set_updated_at
  BEFORE UPDATE ON public.topic_state
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
