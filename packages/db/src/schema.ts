/**
 * Throughline schema — Drizzle is the TYPE source, SQL is the TRUTH.
 *
 * Every table here is created by a numbered file in `../migrations`. This file
 * must be kept in agreement with those, and never used to generate them: a
 * drizzle-kit diff cannot express the grants, policies and CHECK constraints
 * that carry most of the security weight, and a schema that is only half
 * expressible in the ORM is a schema that silently loses the other half.
 *
 * ── The one architectural bet ────────────────────────────────────────────────
 * `courses → domains → objectives → topics` is course-agnostic. A CompTIA
 * domain, a Cisco module and a FastAPI chapter are the same four tables with
 * different rows. Adding a certification must require ZERO new columns and zero
 * migrations. Stage 5 (CCNA, docs/PRD.md §9) is the deliberate test of this, and
 * `content/src/jobs/rehearse-second-course.ts` is the cheap rehearsal of it.
 *
 * If you find yourself adding `cisco_module_number` or `comptia_weight`, stop.
 * The exam-shaped variation belongs in `courses.exam_shape` (jsonb), which is
 * read by the exam simulator and never by a query predicate.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  real,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

// ─────────────────────────────────────────────────────────────────────────────
// Enums
// ─────────────────────────────────────────────────────────────────────────────

/** draft → live → superseded. Retiring an exam version supersedes it; rows are
 *  never edited in place (docs/PRD.md §4). */
export const courseStatus = pgEnum("course_status", ["draft", "live", "superseded"]);

/**
 * The single most important enum in the system.
 *
 * `draft`     — reserved; a row a job created but did not finish.
 * `staged`    — generated, not yet human-reviewed. UNREACHABLE through the API:
 *               the RLS policies in migration 0007 grant SELECT to
 *               `authenticated` only `WHERE review_status = 'approved'`.
 * `approved`  — passed deterministic verification AND human review. Serveable.
 * `rejected`  — a reviewer refused it. Kept, not deleted, so the provenance
 *               trail survives (docs/LEGAL.md §2).
 * `superseded`— replaced by a newer row, which points back via `superseded_by`.
 */
export const reviewStatus = pgEnum("review_status", [
  "draft",
  "staged",
  "approved",
  "rejected",
  "superseded",
]);

export const questionKind = pgEnum("question_kind", ["mcq", "multi", "pbq"]);

export const difficulty = pgEnum("difficulty", ["intro", "core", "stretch"]);

/** `--dry` | `--stage` | `--live`. See content/src/lib/runner.ts. */
export const jobMode = pgEnum("job_mode", ["dry", "stage", "live"]);

export const enrollmentStatus = pgEnum("enrollment_status", ["active", "paused", "completed"]);

/** FSRS card states. */
export const fsrsState = pgEnum("fsrs_state", ["new", "learning", "review", "relearning"]);

// ─────────────────────────────────────────────────────────────────────────────
// Content spine — the course-agnostic four
// ─────────────────────────────────────────────────────────────────────────────

export const courses = pgTable(
  "courses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** URL-safe, stable, globally unique. e.g. `comptia-network-plus-n10-009`. */
    slug: text("slug").notNull(),
    /** `CompTIA`, `Cisco`, `AWS`. Descriptive use only — never a logo, never in
     *  our product or domain name (docs/LEGAL.md §1). */
    vendor: text("vendor").notNull(),
    /** The vendor's exam code. `N10-009`, `200-301`. */
    code: text("code").notNull(),
    name: text("name").notNull(),
    /** Objectives-document version, e.g. `4.0`. Stamped onto every artefact as
     *  `course_version` so a retiring exam is superseded, never edited. */
    version: text("version").notNull(),
    status: courseStatus("status").notNull().default("draft"),
    /**
     * Everything exam-shaped that would otherwise become a column:
     *   { duration_min: 90, question_count: 90,
     *     scale: { min: 100, max: 900, pass: 720 } }
     * Read by the exam simulator, never by a query predicate. This is the
     * pressure-release valve that keeps the other three tables course-agnostic.
     */
    examShape: jsonb("exam_shape").notNull().default(sql`'{}'::jsonb`),
    retiresAt: timestamp("retires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("courses_slug_key").on(t.slug),
    unique("courses_vendor_code_version_key").on(t.vendor, t.code, t.version),
  ],
);

export const domains = pgTable(
  "domains",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    ordinal: smallint("ordinal").notNull(),
    /** The vendor's own domain number, as text. `1`, `2`. Text because Cisco
     *  uses `1.0` and some vendors use letters. */
    code: text("code").notNull(),
    name: text("name").notNull(),
    /** Exam weight. N10-009: 23/20/19/14/24. Drives study-plan weighting and
     *  exam-simulation sampling. */
    weightPct: numeric("weight_pct", { precision: 5, scale: 2 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("domains_course_code_key").on(t.courseId, t.code),
    index("domains_course_ordinal_idx").on(t.courseId, t.ordinal),
  ],
);

export const objectives = pgTable(
  "objectives",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    domainId: uuid("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    ordinal: smallint("ordinal").notNull(),
    /** `1.1`, `1.2`. */
    code: text("code").notNull(),
    /** Verbatim from the published objectives document. */
    title: text("title").notNull(),
    /**
     * Where the objectives document came from, and the SHA-256 of the exact
     * bytes we read. The whole provenance model rests on these two being real:
     * an objective typed from memory has no source and cannot be defended if
     * challenged (docs/LEGAL.md §2). `ingest-objectives` refuses to write a row
     * without both.
     */
    sourceUrl: text("source_url").notNull(),
    sourceHash: text("source_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("objectives_domain_code_key").on(t.domainId, t.code),
    index("objectives_domain_ordinal_idx").on(t.domainId, t.ordinal),
  ],
);

export const topics = pgTable(
  "topics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    objectiveId: uuid("objective_id")
      .notNull()
      .references(() => objectives.id, { onDelete: "cascade" }),
    ordinal: smallint("ordinal").notNull(),
    /** Unique within the objective. `cidr-notation`, `subnet-masks`. */
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("topics_objective_slug_key").on(t.objectiveId, t.slug),
    index("topics_objective_ordinal_idx").on(t.objectiveId, t.ordinal),
  ],
);

// ─────────────────────────────────────────────────────────────────────────────
// Artefacts — one row per generated item
//
// Every artefact carries the same six review/provenance columns. They are
// repeated rather than factored into a shared parent table on purpose: a single
// polymorphic `artefacts` table would make the RLS predicate
// (`review_status = 'approved'`) depend on a discriminator column, and would
// make every serving query a join. The repetition is the cheaper mistake.
// ─────────────────────────────────────────────────────────────────────────────

export const lessons = pgTable(
  "lessons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    courseVersion: text("course_version").notNull(),
    title: text("title").notNull(),
    bodyMd: text("body_md").notNull(),
    estimatedMinutes: smallint("estimated_minutes"),
    reviewStatus: reviewStatus("review_status").notNull().default("staged"),
    provenanceId: uuid("provenance_id").references(() => contentProvenance.id, {
      onDelete: "set null",
    }),
    reviewedBy: uuid("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    supersededBy: uuid("superseded_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("lessons_topic_idx").on(t.topicId)],
);

export const flashcards = pgTable(
  "flashcards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    courseVersion: text("course_version").notNull(),
    front: text("front").notNull(),
    back: text("back").notNull(),
    /** Optional cue shown before the answer. Not a second answer. */
    hint: text("hint"),
    reviewStatus: reviewStatus("review_status").notNull().default("staged"),
    provenanceId: uuid("provenance_id").references(() => contentProvenance.id, {
      onDelete: "set null",
    }),
    reviewedBy: uuid("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    supersededBy: uuid("superseded_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("flashcards_topic_idx").on(t.topicId)],
);

export const questions = pgTable(
  "questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    /**
     * Denormalised from topics → objectives. Exam simulation samples by domain
     * weight, which means filtering ~90 questions by objective across a table
     * that will hold tens of thousands. Two joins per sample, on every exam
     * start, to avoid one column is the wrong trade. Kept honest by a trigger
     * in migration 0003.
     */
    objectiveId: uuid("objective_id")
      .notNull()
      .references(() => objectives.id, { onDelete: "cascade" }),
    courseVersion: text("course_version").notNull(),
    kind: questionKind("kind").notNull(),
    stem: text("stem").notNull(),
    /** `[{ key: "a", text: "…" }, …]`. Keys are stable; display order is not. */
    options: jsonb("options").notNull(),
    /** The subset of option keys that are correct. Length 1 for `mcq`. */
    correctKeys: text("correct_keys").array().notNull(),
    /** Why the right answer is right AND why the plausible wrong ones are
     *  wrong. "They tell you the answer. We tell you why you got it wrong."
     *  (docs/PRD.md §1) */
    rationale: text("rationale").notNull(),
    difficulty: difficulty("difficulty").notNull().default("core"),
    /**
     * True when the item was produced by a procedural generator rather than a
     * model (docs/PRD.md §5.5). Provably correct, zero generation cost, and it
     * needs no plagiarism gate because there is no source text to copy.
     */
    procedural: boolean("procedural").notNull().default(false),
    reviewStatus: reviewStatus("review_status").notNull().default("staged"),
    provenanceId: uuid("provenance_id").references(() => contentProvenance.id, {
      onDelete: "set null",
    }),
    reviewedBy: uuid("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    supersededBy: uuid("superseded_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("questions_topic_idx").on(t.topicId),
    index("questions_objective_idx").on(t.objectiveId),
    check("questions_correct_keys_nonempty", sql`cardinality(${t.correctKeys}) > 0`),
    check(
      "questions_mcq_single_key",
      sql`${t.kind} <> 'mcq' OR cardinality(${t.correctKeys}) = 1`,
    ),
  ],
);

export const tutorCards = pgTable(
  "tutor_cards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** One per topic. The tutor's entire retrieval surface. */
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    courseVersion: text("course_version").notNull(),
    body: text("body").notNull(),
    /**
     * ~450 tokens, enforced by a CHECK in migration 0003 rather than left to
     * the generator's good intentions.
     *
     * This number is the unit economics. There is no live RAG at tutor time
     * (docs/PRD.md §8), so the retrieval context is exactly this card and its
     * size is constant. A card that quietly grows to 2,000 tokens raises the
     * per-turn cost of every tutor interaction in the product, and the failure
     * is invisible until the OpenRouter bill arrives. The CHECK is the cheapest
     * possible place to catch it.
     */
    tokenCount: integer("token_count").notNull(),
    reviewStatus: reviewStatus("review_status").notNull().default("staged"),
    provenanceId: uuid("provenance_id").references(() => contentProvenance.id, {
      onDelete: "set null",
    }),
    reviewedBy: uuid("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    supersededBy: uuid("superseded_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("tutor_cards_topic_idx").on(t.topicId),
    check("tutor_cards_token_budget", sql`${t.tokenCount} > 0 AND ${t.tokenCount} <= 600`),
  ],
);

/**
 * The fixed vocabulary the tutor state machine diagnoses against.
 *
 * NOT a per-topic artefact — a global taxonomy with optional objective scoping,
 * which is why it has `objective_id` rather than `topic_id`. The DIAGNOSE phase
 * selects a code from this table; anything the model emits outside the set is
 * DROPPED, not coerced (docs/PRD.md §5.1). Coercing a novel diagnosis onto the
 * nearest known code is how a tutor confidently teaches the wrong correction.
 */
export const misconceptions = pgTable(
  "misconceptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Stable, globally unique, snake_case. `confuses_broadcast_with_network_address`. */
    code: text("code").notNull(),
    /** NULL = applies across every course. Set = scoped to one objective. */
    objectiveId: uuid("objective_id").references(() => objectives.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** What the learner believes, and what makes it wrong. Written for the
     *  reviewer, not shown to the learner. */
    description: text("description").notNull(),
    reviewStatus: reviewStatus("review_status").notNull().default("staged"),
    provenanceId: uuid("provenance_id").references(() => contentProvenance.id, {
      onDelete: "set null",
    }),
    reviewedBy: uuid("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("misconceptions_code_key").on(t.code),
    index("misconceptions_objective_idx").on(t.objectiveId),
  ],
);

/**
 * Pre-generated hints, walked one rung at a time by the HINT phase.
 *
 * ~40% of tutor turns are served entirely from here with no model call at all
 * (docs/PRD.md §5.1), which is most of why per-user inference cost is ~£0.26/mo
 * rather than several pounds.
 */
export const hintLadders = pgTable(
  "hint_ladders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    /** The misconception this ladder corrects. One ladder per (question,
     *  misconception): the same wrong answer gets a different walk depending on
     *  WHY it was wrong. */
    misconceptionId: uuid("misconception_id")
      .notNull()
      .references(() => misconceptions.id, { onDelete: "cascade" }),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    courseVersion: text("course_version").notNull(),
    /** Ordered rungs: `[{ ordinal: 1, text: "…" }, …]`. 3–4 of them, each
     *  narrower than the last, the final one short of the answer. */
    steps: jsonb("steps").notNull(),
    reviewStatus: reviewStatus("review_status").notNull().default("staged"),
    provenanceId: uuid("provenance_id").references(() => contentProvenance.id, {
      onDelete: "set null",
    }),
    reviewedBy: uuid("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    supersededBy: uuid("superseded_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("hint_ladders_question_misconception_key").on(t.questionId, t.misconceptionId),
    index("hint_ladders_topic_idx").on(t.topicId),
  ],
);

// ─────────────────────────────────────────────────────────────────────────────
// Provenance + jobs
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Every job run, in every mode.
 *
 * The token and cost columns are the piece hanko never had: it recorded no
 * spend data at all, so "what did this content cost?" was unanswerable after
 * the fact and the answer had to be reconstructed from provider invoices. With
 * a <£7/cert budget and a 60-exam backlog, an unmeasured per-cert cost is a
 * business risk, not a reporting inconvenience.
 */
export const jobRuns = pgTable(
  "job_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The job's file name. `generate-questions`. */
    job: text("job").notNull(),
    mode: jobMode("mode").notNull(),
    /** Free-form scope the run was invoked with — `--objective 1.4` etc.
     *  Recorded so a run can be reproduced exactly. */
    args: jsonb("args").notNull().default(sql`'{}'::jsonb`),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /** NULL while in flight. A row stuck at NULL is a crashed run, and that is
     *  deliberately visible rather than tidied away. */
    ok: boolean("ok"),
    summary: jsonb("summary").notNull().default(sql`'{}'::jsonb`),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    /** USD, 6dp. Individual calls cost fractions of a cent. */
    costUsd: numeric("cost_usd", { precision: 12, scale: 6 }).notNull().default("0"),
    model: text("model"),
    error: text("error"),
  },
  (t) => [index("job_runs_job_started_idx").on(t.job, t.startedAt)],
);

/**
 * One row per generated artefact, written before the artefact itself.
 *
 * This is the evidence trail docs/LEGAL.md §2 requires: if challenged, we can
 * show where any item came from, what produced it, which prompt version, what
 * the verifiers said, and who signed it off.
 */
export const contentProvenance = pgTable(
  "content_provenance",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jobRunId: uuid("job_run_id")
      .notNull()
      .references(() => jobRuns.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    /** Bumped on any prompt edit. The only way to attribute a quality
     *  regression to a prompt change after the fact. */
    promptVersion: text("prompt_version").notNull(),
    /** What the generator was shown: objective codes, source hashes, the
     *  tutor_card ids used as context. */
    sourceRefs: jsonb("source_refs").notNull().default(sql`'{}'::jsonb`),
    /** Plagiarism gate, two independent signals (content/src/lib/similarity.ts).
     *  NULL for procedural items, which have no source text to copy. */
    similarityLongestRun: integer("similarity_longest_run"),
    similarityJaccard: numeric("similarity_jaccard", { precision: 5, scale: 4 }),
    /**
     * Either similarity signal tripped. hanko flagged and moved on; here a
     * flagged row CANNOT be promoted without a recorded reviewer override —
     * enforced by the promote job, not by a reviewer remembering.
     */
    flagged: boolean("flagged").notNull().default(false),
    /** Set only when a human knowingly promotes a flagged row. Both this and
     *  the artefact's `reviewed_by` are then required. */
    flagOverrideBy: uuid("flag_override_by"),
    flagOverrideReason: text("flag_override_reason"),
    /** Per-verifier verdicts: `{ ipv4: { passed: true, checks: 12 }, … }`. */
    verifierResults: jsonb("verifier_results").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("content_provenance_job_run_idx").on(t.jobRunId),
    index("content_provenance_flagged_idx").on(t.flagged),
  ],
);

// ─────────────────────────────────────────────────────────────────────────────
// Identity — defined now, used at Stage 1
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Mirrors `auth.users`, created by the `handle_new_user()` trigger in migration
 * 0005. The FK to `auth.users` is cross-schema and so lives only in SQL —
 * Drizzle cannot model it.
 */
export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey(),
  displayName: text("display_name"),
  avatarUrl: text("avatar_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ─────────────────────────────────────────────────────────────────────────────
// Progress — defined now, used at Stage 1
// ─────────────────────────────────────────────────────────────────────────────

export const enrollments = pgTable(
  "enrollments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    status: enrollmentStatus("status").notNull().default("active"),
    targetExamDate: timestamp("target_exam_date", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique("enrollments_user_course_key").on(t.userId, t.courseId)],
);

/**
 * FSRS scheduling state, one row per (user, flashcard).
 *
 * Deliberately keyed on the flashcard and NOT on the enrollment: cross-course
 * progress (docs/PRD.md §5.4) requires that someone who learned the OSI model
 * for Network+ carries that scheduling state into CCNA rather than restarting
 * from zero. That is the strongest argument for a subscription over a one-off
 * purchase, and it is only possible because the content model is course-
 * agnostic. Keying this table on enrollment would have quietly destroyed it.
 */
export const cardReviews = pgTable(
  "card_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    flashcardId: uuid("flashcard_id")
      .notNull()
      .references(() => flashcards.id, { onDelete: "cascade" }),
    state: fsrsState("state").notNull().default("new"),
    /** FSRS memory-state parameters. `real` (float4) is ample: FSRS itself is
     *  not precise to more than a few significant figures. */
    stability: real("stability"),
    difficulty: real("difficulty"),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull().defaultNow(),
    reps: integer("reps").notNull().default(0),
    lapses: integer("lapses").notNull().default(0),
    lastReview: timestamp("last_review", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("card_reviews_user_flashcard_key").on(t.userId, t.flashcardId),
    /** The due-queue read: "what does this user owe me right now?" */
    index("card_reviews_user_due_idx").on(t.userId, t.dueAt),
  ],
);

export const questionAttempts = pgTable(
  "question_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    /** Denormalised for the weak-area report, which aggregates by objective. */
    objectiveId: uuid("objective_id")
      .notNull()
      .references(() => objectives.id, { onDelete: "cascade" }),
    selectedKeys: text("selected_keys").array().notNull(),
    correct: boolean("correct").notNull(),
    msElapsed: integer("ms_elapsed"),
    /** Set when a tutor session diagnosed this attempt. The link between "got
     *  it wrong" and "here is why" — and the raw material for checking whether
     *  the misconception vocabulary actually covers reality. */
    misconceptionId: uuid("misconception_id").references(() => misconceptions.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("question_attempts_user_created_idx").on(t.userId, t.createdAt),
    index("question_attempts_user_objective_idx").on(t.userId, t.objectiveId),
  ],
);

/** Per-topic mastery. Reweights the study plan; feeds the readiness estimate,
 *  which is labelled "estimated" everywhere without exception (docs/PRD.md §5.3). */
export const topicState = pgTable(
  "topic_state",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    topicId: uuid("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    /** 0.0000–1.0000. An estimate, and named as one everywhere it surfaces. */
    mastery: numeric("mastery", { precision: 5, scale: 4 }).notNull().default("0"),
    attempts: integer("attempts").notNull().default(0),
    correct: integer("correct").notNull().default(0),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("topic_state_user_topic_key").on(t.userId, t.topicId),
    check("topic_state_mastery_range", sql`${t.mastery} >= 0 AND ${t.mastery} <= 1`),
  ],
);

// ─────────────────────────────────────────────────────────────────────────────
// Deferred to Stage 2, deliberately:
//   tutor_sessions, tutor_turns, budget_counters, usage_ledger, entitlements.
//
// Their shape is not knowable until the tutor state machine exists, and
// guessing it now would mean either living with a wrong guess or migrating
// twice. Migrations are additive, so nothing is lost by waiting.
//
// Two constraints already fixed for when they land:
//   • budget counters are MONOTONIC and in Postgres, never Redis. A dropped
//     Redis write that loses a rate-limit token is an inconvenience; one that
//     loses a spend counter is an unbounded bill (docs/SERVICES.md §4).
//   • reservation is atomic and happens BEFORE the model call. Zero rows
//     returned means the model is never invoked (app/README.md).
// ─────────────────────────────────────────────────────────────────────────────
