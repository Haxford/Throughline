-- 0003 — artefacts. One row per generated item.
--
-- ── review_status is the safety property of the whole system ──────────────────
-- Everything defaults to 'staged'. Migration 0007 grants `authenticated` SELECT
-- on these tables only `WHERE review_status = 'approved'`, so a staged row is
-- unreachable through the API even by application bug. Generation therefore
-- cannot produce serveable content, and "human review is the bottleneck" is a
-- fact about the database rather than a policy someone has to remember.
--
-- `provenance_id` is a bare uuid here and gains its FK in 0004, because
-- content_provenance does not exist yet. Kept in the plan's stated order rather
-- than shuffled, since the migration numbers are referenced elsewhere.

CREATE TYPE public.review_status AS ENUM (
  'draft',       -- a job started this and did not finish
  'staged',      -- generated; NOT serveable
  'approved',    -- verified AND human-reviewed; serveable
  'rejected',    -- a reviewer refused it; kept for the provenance trail
  'superseded'   -- replaced; points forward via superseded_by
);

CREATE TYPE public.question_kind AS ENUM ('mcq', 'multi', 'pbq');
CREATE TYPE public.difficulty    AS ENUM ('intro', 'core', 'stretch');

-- ─────────────────────────────────────────────────────────────────────────────
-- lessons
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.lessons (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id          uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  -- Stamped on every artefact so a retiring exam version is superseded wholesale
  -- and never edited in place.
  course_version    text NOT NULL,
  title             text NOT NULL,
  body_md           text NOT NULL,
  estimated_minutes smallint,
  review_status     public.review_status NOT NULL DEFAULT 'staged',
  provenance_id     uuid,
  reviewed_by       uuid,
  reviewed_at       timestamptz,
  superseded_by     uuid REFERENCES public.lessons(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  -- Approval is a human act with a name and a date attached, or it is not
  -- approval. This is the constraint that stops a bulk UPDATE from quietly
  -- promoting an entire domain (docs/LEGAL.md §2 requires a reviewer on the
  -- provenance trail).
  CONSTRAINT lessons_approved_needs_reviewer
    CHECK (review_status <> 'approved' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE INDEX lessons_topic_idx ON public.lessons (topic_id);

CREATE TRIGGER lessons_set_updated_at
  BEFORE UPDATE ON public.lessons
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- flashcards
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.flashcards (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id       uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  course_version text NOT NULL,
  front          text NOT NULL,
  back           text NOT NULL,
  hint           text,
  review_status  public.review_status NOT NULL DEFAULT 'staged',
  provenance_id  uuid,
  reviewed_by    uuid,
  reviewed_at    timestamptz,
  superseded_by  uuid REFERENCES public.flashcards(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT flashcards_approved_needs_reviewer
    CHECK (review_status <> 'approved' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE INDEX flashcards_topic_idx ON public.flashcards (topic_id);

CREATE TRIGGER flashcards_set_updated_at
  BEFORE UPDATE ON public.flashcards
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- questions
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.questions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id       uuid NOT NULL,
  -- Denormalised from topics. Exam simulation samples ~90 questions by DOMAIN
  -- WEIGHT on every exam start; two joins per sample to avoid one column is the
  -- wrong trade.
  objective_id   uuid NOT NULL,
  course_version text NOT NULL,
  kind           public.question_kind NOT NULL,
  stem           text NOT NULL,
  -- [{ "key": "a", "text": "…" }, …]. Keys are stable; display order is not.
  options        jsonb NOT NULL,
  correct_keys   text[] NOT NULL,
  -- Why the right answer is right AND why each plausible wrong one is wrong.
  -- "They tell you the answer. We tell you why you got it wrong."
  rationale      text NOT NULL,
  difficulty     public.difficulty NOT NULL DEFAULT 'core',
  -- Produced by a procedural generator (content/src/verify/ipv4.ts) rather than
  -- a model: provably correct, zero generation cost, and no plagiarism gate
  -- needed because there is no source text to copy (docs/PRD.md §5.5).
  procedural     boolean NOT NULL DEFAULT false,
  review_status  public.review_status NOT NULL DEFAULT 'staged',
  provenance_id  uuid,
  reviewed_by    uuid,
  reviewed_at    timestamptz,
  superseded_by  uuid REFERENCES public.questions(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),

  -- The composite FK is what makes the denormalisation safe: objective_id
  -- cannot be set to anything other than the objective the topic actually
  -- belongs to, because the pair must exist in topics. No trigger, no drift.
  CONSTRAINT questions_topic_objective_fk
    FOREIGN KEY (topic_id, objective_id)
    REFERENCES public.topics (id, objective_id) ON DELETE CASCADE,

  -- Lets question_attempts pull the same trick in 0006.
  CONSTRAINT questions_id_objective_key UNIQUE (id, objective_id),

  CONSTRAINT questions_correct_keys_nonempty CHECK (cardinality(correct_keys) > 0),
  -- An 'mcq' with two correct keys is an authoring mistake that presents to the
  -- learner as an unfair question and to us as an inexplicable accuracy dip.
  CONSTRAINT questions_mcq_single_key
    CHECK (kind <> 'mcq' OR cardinality(correct_keys) = 1),
  CONSTRAINT questions_options_is_array CHECK (jsonb_typeof(options) = 'array'),
  CONSTRAINT questions_approved_needs_reviewer
    CHECK (review_status <> 'approved' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE INDEX questions_topic_idx     ON public.questions (topic_id);
CREATE INDEX questions_objective_idx ON public.questions (objective_id);

CREATE TRIGGER questions_set_updated_at
  BEFORE UPDATE ON public.questions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- tutor_cards
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.tutor_cards (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id       uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  course_version text NOT NULL,
  body           text NOT NULL,
  token_count    integer NOT NULL,
  review_status  public.review_status NOT NULL DEFAULT 'staged',
  provenance_id  uuid,
  reviewed_by    uuid,
  reviewed_at    timestamptz,
  superseded_by  uuid REFERENCES public.tutor_cards(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),

  -- ~450 tokens, enforced here rather than left to the generator's good
  -- intentions.
  --
  -- This constraint IS the unit economics. There is no live RAG at tutor time
  -- (docs/PRD.md §8), so the retrieval context for every tutor turn is exactly
  -- this card, and its size is therefore constant and predictable. A card that
  -- quietly grows to 2,000 tokens raises the marginal cost of every tutor
  -- interaction in the product, and the failure is invisible until the
  -- OpenRouter invoice arrives. 600 is the ceiling, not the target.
  CONSTRAINT tutor_cards_token_budget CHECK (token_count > 0 AND token_count <= 600),

  -- One serveable card per topic per course version. Partial, so superseded and
  -- rejected drafts accumulate freely — the trail is the point.
  CONSTRAINT tutor_cards_approved_needs_reviewer
    CHECK (review_status <> 'approved' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE INDEX tutor_cards_topic_idx ON public.tutor_cards (topic_id);

CREATE UNIQUE INDEX tutor_cards_one_approved_per_topic
  ON public.tutor_cards (topic_id, course_version)
  WHERE review_status = 'approved';

CREATE TRIGGER tutor_cards_set_updated_at
  BEFORE UPDATE ON public.tutor_cards
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- misconceptions — the fixed vocabulary the tutor diagnoses against
--
-- NOT a per-topic artefact: a global taxonomy with optional objective scoping,
-- hence objective_id rather than topic_id. The DIAGNOSE phase selects a code
-- from this table and anything the model emits outside the set is DROPPED, not
-- coerced (docs/PRD.md §5.1). Coercing a novel diagnosis onto the nearest known
-- code is how a tutor confidently delivers the wrong correction — which is
-- worse than declining to diagnose at all.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.misconceptions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          text NOT NULL,
  -- NULL = applies across every course. The OSI model is misunderstood the same
  -- way whether the learner is sitting Network+ or CCNA, and a global row is
  -- what lets the learner model compound across courses.
  objective_id  uuid REFERENCES public.objectives(id) ON DELETE CASCADE,
  name          text NOT NULL,
  description   text NOT NULL,
  review_status public.review_status NOT NULL DEFAULT 'staged',
  provenance_id uuid,
  reviewed_by   uuid,
  reviewed_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT misconceptions_code_key UNIQUE (code),
  CONSTRAINT misconceptions_code_format CHECK (code ~ '^[a-z0-9]+(_[a-z0-9]+)*$'),
  CONSTRAINT misconceptions_approved_needs_reviewer
    CHECK (review_status <> 'approved' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE INDEX misconceptions_objective_idx ON public.misconceptions (objective_id);

CREATE TRIGGER misconceptions_set_updated_at
  BEFORE UPDATE ON public.misconceptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- hint_ladders
--
-- ~40% of tutor turns are served entirely from here with NO model call at all,
-- which is most of the reason per-user inference is ~£0.26/month rather than
-- several pounds (docs/SERVICES.md §5).
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.hint_ladders (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id      uuid NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  -- One ladder per (question, misconception): the same wrong answer earns a
  -- different walk depending on WHY it was wrong. That distinction is the
  -- entire difference between a tutor and a question bank.
  misconception_id uuid NOT NULL REFERENCES public.misconceptions(id) ON DELETE CASCADE,
  topic_id         uuid NOT NULL REFERENCES public.topics(id) ON DELETE CASCADE,
  course_version   text NOT NULL,
  -- Ordered rungs: [{ "ordinal": 1, "text": "…" }, …]. 3–4, each narrower than
  -- the last, the final one stopping short of the answer.
  steps            jsonb NOT NULL,
  review_status    public.review_status NOT NULL DEFAULT 'staged',
  provenance_id    uuid,
  reviewed_by      uuid,
  reviewed_at      timestamptz,
  superseded_by    uuid REFERENCES public.hint_ladders(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT hint_ladders_question_misconception_key UNIQUE (question_id, misconception_id),
  CONSTRAINT hint_ladders_steps_is_array CHECK (jsonb_typeof(steps) = 'array'),
  -- A one-rung "ladder" is a hint, and a hint that jumps straight to the answer
  -- is the question bank behaviour we exist to be better than.
  CONSTRAINT hint_ladders_step_count
    CHECK (jsonb_array_length(steps) BETWEEN 2 AND 5),
  CONSTRAINT hint_ladders_approved_needs_reviewer
    CHECK (review_status <> 'approved' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE INDEX hint_ladders_topic_idx    ON public.hint_ladders (topic_id);
CREATE INDEX hint_ladders_question_idx ON public.hint_ladders (question_id);

CREATE TRIGGER hint_ladders_set_updated_at
  BEFORE UPDATE ON public.hint_ladders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
