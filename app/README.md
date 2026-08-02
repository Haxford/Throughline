# Throughline — app

The web application. Next.js (App Router) + Supabase Postgres + Drizzle + Stripe + Upstash Redis.

Greenfield. **No code carried over from `hanko`** — the patterns below are to be implemented fresh.

Docs live in `../docs`. Read `../docs/PRD.md` first.

## Non-negotiable patterns

- **Single entitlement choke point.** One `requireEntitlement()` at the top of every cost-incurring
  route. **Not middleware, not UI.**
- **Atomic budget reservation.** `reserveTurn` before any model call. Zero rows returned means the
  model is never invoked. Counters are monotonic, in **Postgres, not Redis**.
- **Constrained JSON generation.** All LLM output uses `response_format: json_object`, validated
  against a fixed schema and vocabulary. Out-of-vocabulary values are **dropped, not coerced**.
- **RLS on every user-owned table.** Owner-read-only by default, written in the same migration as the
  table.
- **Course-agnostic.** `course → domain → objective → topic → {lesson, flashcards, questions,
  tutor_card, hint_ladder, exercise}`. Adding a certification must require **zero new application
  code**. Course-specific code means the model has failed.

## Status

Stage 0. Schema, RLS and migrations first. **No UI until Domain 1 content exists and has been
reviewed.**

## Setup

```
# not yet scaffolded
```

Secrets go in `.env` (gitignored). Never commit them. See `../docs/OPERATIONS.md` §2.
