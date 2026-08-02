# Throughline

> The layer between your course and the exam.

A paid AI tutor for IT certifications. Read [`docs/PRD.md`](docs/PRD.md) first.

**Status: Stage 0** — schema, content pipeline, and Network+ N10-009 Domain 1. No UI.

---

## Layout

One repo, npm workspaces. `app/` and `content/` both depend on the schema; two repos meant every
migration was a coordinated two-repo change and the schema drifted — which is precisely the failure
mode the Stage 5 test exists to catch.

```
packages/db/     schema + migrations + runner — the single source of truth
content/         generation + verification jobs (tsx)
app/             Next.js — empty until Stage 1
docs/            PRD, business plan, operations, legal, services
```

## Setup

```sh
npm install
cp .env.example .env      # fill in DATABASE_URL, DATABASE_URL_DIRECT, OPENROUTER_API_KEY
npm run db:migrate:dry    # list pending migrations, apply nothing
npm run db:migrate        # apply
npm test                  # verifier suite — must be 100%
```

## The two properties everything else hangs off

**1. Adding a course requires zero application code.** `course → domain → objective → topic →
artefacts`. A CompTIA domain, a Cisco module and a FastAPI chapter populate the same four tables with
different rows. Adding a certification must never require a migration. Stage 5 (CCNA) is the
deliberate test; `npm run rehearse:stage5` runs a cheap version of it now.

**2. Generation cannot produce serveable content.** Jobs have three modes and `--live` is a
*promotion* step, not a bigger `--stage`:

| Mode | API calls | Writes | Effect |
|---|---|---|---|
| `--dry` | none | none | Enumerates targets and prints them. **The default.** |
| `--stage` | yes | `review_status='staged'` | Generates. Invisible to learners |
| `--live` | none | `staged` → `approved` | Promotes rows that passed verification **and** human review |

The mode boundary is structural, not a policy someone has to remember: in `--dry` the job is handed a
model client that throws and a database handle that refuses writes. That is what makes "human review
is the bottleneck" a fact about the code rather than an intention.

## Verification

See [`docs/OPERATIONS.md`](docs/OPERATIONS.md) §2. The Stage 0 gates:

```sh
npm test                  # deterministic verifiers — 100% required
npm run verify:security   # grants + RLS, as anon and as authenticated
npm run rehearse:stage5   # second course with zero schema change
```
