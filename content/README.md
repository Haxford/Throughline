# Throughline — content

Content generation, verification and review pipeline. TypeScript run via `tsx`, scheduled on GitHub
Actions cron.

Docs live in `../docs`. Read `../docs/PRD.md` §4–6 and `../docs/LEGAL.md` §2 before writing a single
job.

## Three-mode jobs

Every content job supports exactly three modes:

| Mode | Behaviour |
|---|---|
| `--dry` | Lists targets. **Zero writes, zero API calls.** |
| `--stage` | Writes to staging tables. Not served to anyone |
| `--live` | Promotes reviewed content to production tables |

Every run is recorded to a `job_runs` table with a webhook notification. A job that cannot report its
own outcome is not finished.

## Generated content is not trusted

Nothing is served until it has passed, in order:

1. **Constrained JSON generation** — `response_format: json_object`, validated against a fixed
   vocabulary. Anything outside it is dropped, not coerced.
2. **Deterministic verifiers** — subnetting maths, port/protocol facts, standards numbers checked in
   code. **100% pass required.**
3. **Plagiarism gate** — n-gram similarity against source material. Items must be **provably**
   original. This is a legal control (`../docs/LEGAL.md` §2), not a quality nicety.
4. **Human review** — ~1,200 items per cert, ~14h. The real bottleneck of the business.
5. **Provenance** — source objective, generating model, prompt version, verifier results, reviewer,
   review date recorded on every item.

## Hard rules

- **Generate from published objectives only.**
- **Never** ingest braindumps, recalled questions or memory dumps — not even to check coverage.
  Breaching this invalidates the founders' own certifications.
- If a reviewer recognises an item from a real exam, **delete it** — do not edit it.
- Every row carries `course_version`. A retiring exam version is **superseded, never edited in
  place**.

## Status

Stage 0. Target: Network+ N10-009 Domain 1, generated and reviewed, before any UI is built.
