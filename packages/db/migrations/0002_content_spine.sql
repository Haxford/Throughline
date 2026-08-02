-- 0002 — the content spine: courses → domains → objectives → topics.
--
-- These four tables are the architectural bet. A CompTIA domain, a Cisco module
-- and a FastAPI chapter are the SAME four tables with different rows. Adding a
-- certification is a content job plus a human review pass — zero new columns,
-- zero migrations, zero application code (docs/PRD.md §4).
--
-- The pressure that would otherwise force vendor-specific columns is absorbed
-- by `courses.exam_shape` (jsonb), which the exam simulator reads and no query
-- predicate ever touches.
--
-- If a future exam seems to need a fifth level or a vendor-specific column,
-- that is the model failing, and it is cheaper to find out now than with a
-- 60-exam backlog queued behind it. `npm run rehearse:stage5` is the cheap
-- rehearsal of exactly that.

CREATE TYPE public.course_status AS ENUM ('draft', 'live', 'superseded');

-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.courses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        text NOT NULL,
  -- Vendor name as plain text, used descriptively. Never a logo, never in our
  -- product name, never in a domain name (docs/LEGAL.md §1).
  vendor      text NOT NULL,
  code        text NOT NULL,          -- 'N10-009', '200-301'
  name        text NOT NULL,
  version     text NOT NULL,          -- objectives-document version, e.g. '4.0'
  status      public.course_status NOT NULL DEFAULT 'draft',
  -- { duration_min, question_count, scale: { min, max, pass } }
  exam_shape  jsonb NOT NULL DEFAULT '{}'::jsonb,
  retires_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT courses_slug_key UNIQUE (slug),
  -- A new exam version is a NEW ROW, superseding the old one. Never an in-place
  -- edit: learners mid-study on N10-009 must keep seeing N10-009 content after
  -- N10-010 lands (docs/PRD.md §4).
  CONSTRAINT courses_vendor_code_version_key UNIQUE (vendor, code, version),
  CONSTRAINT courses_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);

CREATE TRIGGER courses_set_updated_at
  BEFORE UPDATE ON public.courses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.domains (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id   uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  ordinal     smallint NOT NULL,
  code        text NOT NULL,          -- the vendor's own number, as text
  name        text NOT NULL,
  -- N10-009: 23 / 20 / 19 / 14 / 24. Drives study-plan weighting and exam
  -- sampling. A course whose weights do not total 100 is a data-entry error
  -- that would silently skew every practice exam, so 0008 adds a check view.
  weight_pct  numeric(5,2) NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT domains_course_code_key UNIQUE (course_id, code),
  CONSTRAINT domains_weight_range CHECK (weight_pct > 0 AND weight_pct <= 100)
);

CREATE INDEX domains_course_ordinal_idx ON public.domains (course_id, ordinal);

CREATE TRIGGER domains_set_updated_at
  BEFORE UPDATE ON public.domains
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.objectives (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  domain_id    uuid NOT NULL REFERENCES public.domains(id) ON DELETE CASCADE,
  ordinal      smallint NOT NULL,
  code         text NOT NULL,         -- '1.1', '1.2'
  title        text NOT NULL,         -- verbatim from the published document
  -- The provenance model rests entirely on these two being REAL. An objective
  -- typed from memory has no defensible source, and the published objectives
  -- document is the sole permitted source of scope (docs/LEGAL.md §2).
  -- `ingest-objectives` refuses to write a row without both; these NOT NULLs
  -- are the backstop.
  source_url   text NOT NULL,
  source_hash  text NOT NULL,         -- SHA-256 of the exact bytes ingested
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT objectives_domain_code_key UNIQUE (domain_id, code),
  CONSTRAINT objectives_source_hash_format CHECK (source_hash ~ '^[a-f0-9]{64}$')
);

CREATE INDEX objectives_domain_ordinal_idx ON public.objectives (domain_id, ordinal);

CREATE TRIGGER objectives_set_updated_at
  BEFORE UPDATE ON public.objectives
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────

-- The atomic unit of teaching. One topic → one lesson, its flashcards, its
-- questions, one tutor_card, and hint ladders.
CREATE TABLE public.topics (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  objective_id  uuid NOT NULL REFERENCES public.objectives(id) ON DELETE CASCADE,
  ordinal       smallint NOT NULL,
  slug          text NOT NULL,
  title         text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT topics_objective_slug_key UNIQUE (objective_id, slug),
  CONSTRAINT topics_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  -- Redundant on its own (id is already unique). It exists so that `questions`
  -- can hang a COMPOSITE foreign key off (topic_id, objective_id) in 0003,
  -- which makes its denormalised objective_id impossible to set wrong. A
  -- declarative constraint rather than a trigger nobody remembers to maintain.
  CONSTRAINT topics_id_objective_key UNIQUE (id, objective_id)
);

CREATE INDEX topics_objective_ordinal_idx ON public.topics (objective_id, ordinal);

CREATE TRIGGER topics_set_updated_at
  BEFORE UPDATE ON public.topics
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
