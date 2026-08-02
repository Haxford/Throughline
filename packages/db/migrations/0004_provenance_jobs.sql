-- 0004 — provenance and job runs.
--
-- Two things hanko did not have, both of which turned out to matter:
--
--   1. Jobs with an explicit MODE. hanko's were env-var driven (LIMIT=, FORCE=)
--      and one mistyped variable away from writing live. `job_runs.mode` records
--      which of dry/stage/live a run actually was, so the question "did anything
--      that ran last Tuesday write to production?" has an answer.
--
--   2. Any token or cost data AT ALL. hanko recorded none, so per-item cost had
--      to be reconstructed from provider invoices after the fact. With a <£7/cert
--      budget and a 60-exam backlog, an unmeasured per-cert cost is a business
--      risk rather than a reporting inconvenience.

CREATE TYPE public.job_mode AS ENUM ('dry', 'stage', 'live');

-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.job_runs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job           text NOT NULL,                  -- the job's file name
  mode          public.job_mode NOT NULL,
  -- What the run was scoped to: { "objective": "1.4", "limit": 20 }. Recorded
  -- so a run can be reproduced exactly rather than approximately.
  args          jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  -- NULL while in flight. A row left at NULL is a crashed run, and that is
  -- deliberately visible rather than tidied away by a cleanup task.
  ok            boolean,
  summary       jsonb NOT NULL DEFAULT '{}'::jsonb,
  input_tokens  integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cost_usd      numeric(12,6) NOT NULL DEFAULT 0,
  model         text,
  error         text,

  -- A dry run that spent money is a bug in the harness, and the whole
  -- three-mode design rests on it being impossible. Asserting it here means the
  -- database catches it even if the harness is wrong.
  CONSTRAINT job_runs_dry_is_free
    CHECK (mode <> 'dry' OR (input_tokens = 0 AND output_tokens = 0 AND cost_usd = 0)),
  -- Likewise: --live is a PROMOTION step. It reads staged rows and flips a
  -- status. It does not generate, so it does not call a model.
  CONSTRAINT job_runs_live_is_free
    CHECK (mode <> 'live' OR (input_tokens = 0 AND output_tokens = 0 AND cost_usd = 0)),
  CONSTRAINT job_runs_costs_nonneg
    CHECK (input_tokens >= 0 AND output_tokens >= 0 AND cost_usd >= 0)
);

CREATE INDEX job_runs_job_started_idx ON public.job_runs (job, started_at DESC);
-- Find crashed runs.
CREATE INDEX job_runs_unfinished_idx  ON public.job_runs (started_at) WHERE finished_at IS NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- content_provenance — one row per generated artefact, written BEFORE it.
--
-- This is the evidence trail docs/LEGAL.md §2 requires. If challenged on where
-- an item came from, we can show: the source objective and its document hash,
-- the model, the prompt version, both plagiarism signals, every verifier
-- verdict, and the human who signed it off.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.content_provenance (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_run_id              uuid NOT NULL REFERENCES public.job_runs(id) ON DELETE CASCADE,
  model                   text NOT NULL,
  -- Bumped on any prompt edit. The only way to attribute a quality regression
  -- to a prompt change after the fact.
  prompt_version          text NOT NULL,
  -- What the generator was shown: objective codes, source document hashes, the
  -- ids of any tutor_cards used as context.
  source_refs             jsonb NOT NULL DEFAULT '{}'::jsonb,

  -- Plagiarism gate: two independent signals (content/src/lib/similarity.ts).
  -- NULL for procedural items, which have no source text to copy.
  similarity_longest_run  integer,
  similarity_jaccard      numeric(5,4),

  -- Either signal tripped.
  --
  -- hanko flagged and moved on. Here a flagged row CANNOT be promoted without a
  -- recorded override — enforced by the constraint below rather than by a
  -- reviewer remembering, because "provably original" (docs/LEGAL.md §2) is a
  -- legal control and a control nobody can bypass by forgetting is the only
  -- kind worth having.
  flagged                 boolean NOT NULL DEFAULT false,
  flag_override_by        uuid,
  flag_override_reason    text,

  -- Per-verifier verdicts: { "ipv4": { "passed": true, "checks": 12 }, … }
  verifier_results        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at              timestamptz NOT NULL DEFAULT now(),

  -- An override is a named person and a stated reason, together, or it is not
  -- an override.
  CONSTRAINT content_provenance_override_is_complete
    CHECK (
      (flag_override_by IS NULL AND flag_override_reason IS NULL)
      OR (flag_override_by IS NOT NULL AND flag_override_reason IS NOT NULL)
    ),
  -- Overriding a flag that was never raised means the reviewer misread the
  -- state they were signing off on.
  CONSTRAINT content_provenance_override_needs_flag
    CHECK (flag_override_by IS NULL OR flagged),
  CONSTRAINT content_provenance_jaccard_range
    CHECK (similarity_jaccard IS NULL OR (similarity_jaccard >= 0 AND similarity_jaccard <= 1)),
  CONSTRAINT content_provenance_run_nonneg
    CHECK (similarity_longest_run IS NULL OR similarity_longest_run >= 0)
);

CREATE INDEX content_provenance_job_run_idx ON public.content_provenance (job_run_id);
-- The reviewer's worklist of items needing an explicit decision.
CREATE INDEX content_provenance_flagged_idx ON public.content_provenance (created_at)
  WHERE flagged AND flag_override_by IS NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- Close the forward references from 0003.
--
-- ON DELETE RESTRICT, not SET NULL: an artefact that has lost its provenance is
-- an artefact we cannot say anything defensible about. Deleting provenance out
-- from under live content should be hard.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.lessons        ADD CONSTRAINT lessons_provenance_fk
  FOREIGN KEY (provenance_id) REFERENCES public.content_provenance(id) ON DELETE RESTRICT;
ALTER TABLE public.flashcards     ADD CONSTRAINT flashcards_provenance_fk
  FOREIGN KEY (provenance_id) REFERENCES public.content_provenance(id) ON DELETE RESTRICT;
ALTER TABLE public.questions      ADD CONSTRAINT questions_provenance_fk
  FOREIGN KEY (provenance_id) REFERENCES public.content_provenance(id) ON DELETE RESTRICT;
ALTER TABLE public.tutor_cards    ADD CONSTRAINT tutor_cards_provenance_fk
  FOREIGN KEY (provenance_id) REFERENCES public.content_provenance(id) ON DELETE RESTRICT;
ALTER TABLE public.hint_ladders   ADD CONSTRAINT hint_ladders_provenance_fk
  FOREIGN KEY (provenance_id) REFERENCES public.content_provenance(id) ON DELETE RESTRICT;
ALTER TABLE public.misconceptions ADD CONSTRAINT misconceptions_provenance_fk
  FOREIGN KEY (provenance_id) REFERENCES public.content_provenance(id) ON DELETE RESTRICT;

-- Approved content must carry provenance. Not "should" — an approved row with a
-- NULL provenance_id is an item we cannot show the origin of, which is exactly
-- the position docs/LEGAL.md §2 exists to keep us out of.
--
-- Procedural items are NOT exempt: their provenance row records the generator
-- and its seed, which is what makes them reproducible.
ALTER TABLE public.lessons        ADD CONSTRAINT lessons_approved_needs_provenance
  CHECK (review_status <> 'approved' OR provenance_id IS NOT NULL);
ALTER TABLE public.flashcards     ADD CONSTRAINT flashcards_approved_needs_provenance
  CHECK (review_status <> 'approved' OR provenance_id IS NOT NULL);
ALTER TABLE public.questions      ADD CONSTRAINT questions_approved_needs_provenance
  CHECK (review_status <> 'approved' OR provenance_id IS NOT NULL);
ALTER TABLE public.tutor_cards    ADD CONSTRAINT tutor_cards_approved_needs_provenance
  CHECK (review_status <> 'approved' OR provenance_id IS NOT NULL);
ALTER TABLE public.hint_ladders   ADD CONSTRAINT hint_ladders_approved_needs_provenance
  CHECK (review_status <> 'approved' OR provenance_id IS NOT NULL);
ALTER TABLE public.misconceptions ADD CONSTRAINT misconceptions_approved_needs_provenance
  CHECK (review_status <> 'approved' OR provenance_id IS NOT NULL);

-- ─────────────────────────────────────────────────────────────────────────────
-- The plagiarism gate, enforced in the database.
--
-- A CHECK constraint cannot express this: it would have to read another table.
-- So it is a trigger, and it fires on the ONE transition that matters —
-- anything becoming 'approved'.
--
-- The rule: a row whose provenance is flagged cannot reach 'approved' unless a
-- named human recorded an override and a reason. hanko flagged and moved on,
-- which meant the flag was advisory and its usefulness depended on whoever was
-- reviewing that day. Here it blocks, so the evidence trail docs/LEGAL.md §2
-- requires is produced by the act of promotion rather than alongside it.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.enforce_flagged_override()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  p record;
BEGIN
  IF NEW.review_status <> 'approved' THEN
    RETURN NEW;
  END IF;

  SELECT flagged, flag_override_by, flag_override_reason
    INTO p
    FROM public.content_provenance
   WHERE id = NEW.provenance_id;

  IF p.flagged AND p.flag_override_by IS NULL THEN
    RAISE EXCEPTION
      'cannot approve %.% — provenance % is flagged by the plagiarism gate and has no recorded reviewer override',
      TG_TABLE_NAME, NEW.id, NEW.provenance_id
      USING ERRCODE = 'check_violation',
            HINT = 'Record content_provenance.flag_override_by and flag_override_reason, or reject the item. See docs/LEGAL.md §2.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_flagged_override() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER lessons_enforce_flagged_override
  BEFORE INSERT OR UPDATE OF review_status ON public.lessons
  FOR EACH ROW EXECUTE FUNCTION public.enforce_flagged_override();
CREATE TRIGGER flashcards_enforce_flagged_override
  BEFORE INSERT OR UPDATE OF review_status ON public.flashcards
  FOR EACH ROW EXECUTE FUNCTION public.enforce_flagged_override();
CREATE TRIGGER questions_enforce_flagged_override
  BEFORE INSERT OR UPDATE OF review_status ON public.questions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_flagged_override();
CREATE TRIGGER tutor_cards_enforce_flagged_override
  BEFORE INSERT OR UPDATE OF review_status ON public.tutor_cards
  FOR EACH ROW EXECUTE FUNCTION public.enforce_flagged_override();
CREATE TRIGGER hint_ladders_enforce_flagged_override
  BEFORE INSERT OR UPDATE OF review_status ON public.hint_ladders
  FOR EACH ROW EXECUTE FUNCTION public.enforce_flagged_override();
CREATE TRIGGER misconceptions_enforce_flagged_override
  BEFORE INSERT OR UPDATE OF review_status ON public.misconceptions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_flagged_override();
