/**
 * The three-mode job harness.
 *
 * Every content job runs through `runJob`. It owns the `job_runs` row, the
 * budget, the database connections, and — the point of the file — what a job is
 * PHYSICALLY ABLE to do in each mode.
 *
 *   --dry    no API calls, no writes. Enumerates targets and prints them.
 *            The default when no flag is passed.
 *   --stage  API calls yes; writes create rows at review_status = 'staged'.
 *   --live   NO API calls. Promotes already-staged rows to 'approved'.
 *
 * ── --live is a promotion, not a bigger --stage ──────────────────────────────
 * This is the load-bearing property of the whole pipeline. Generation can never
 * produce serveable content, because the mode that generates cannot approve and
 * the mode that approves cannot generate. "Human review is the bottleneck"
 * therefore stops being a policy someone has to remember and becomes a shape
 * the code cannot express its way around.
 *
 * ── Enforcement is structural, not advisory ──────────────────────────────────
 * hanko's jobs were env-var driven with no mode concept at all — one wrong
 * variable from writing live data — and a comment saying "don't call the API in
 * dry mode" would be exactly that mistake in a nicer font. So:
 *
 *   1. `ctx.generate` is UNDEFINED outside --stage. Not a function that throws
 *      when misused: absent, so a job that calls it in the wrong mode fails to
 *      typecheck.
 *   2. `ctx.sql` is opened READ ONLY at the Postgres session level in --dry.
 *      A buggy job issuing an INSERT is refused by the database (SQLSTATE
 *      25006), not by our own conditional. We do not have to be careful.
 *   3. `job_runs` carries CHECK constraints (migration 0004) asserting that dry
 *      and live runs recorded zero tokens and zero cost. If either mode ever
 *      makes a paid call, the run cannot be closed and the bug is loud.
 *
 * Three independent mechanisms, at the type level, the session level and the
 * schema level. Any one of them catches the mistake.
 */
import { createClient } from "@throughline/db";
import type postgres from "postgres";

import {
  BudgetExceededError,
  BudgetTracker,
  budgetCapFromEnv,
  pricingFromEnv,
  type Usage,
} from "./budget.js";
import {
  configFromEnv,
  createClient as createOpenRouter,
  generate,
  type GenerateArgs,
  type GenerateResult,
} from "./openrouter.js";

export type JobMode = "dry" | "stage" | "live";
export const JOB_MODES: readonly JobMode[] = ["dry", "stage", "live"] as const;

export type Sql = ReturnType<typeof postgres>;

/** What a job may do, given its mode. */
export interface BaseContext {
  mode: JobMode;
  jobRunId: string;
  args: Record<string, string | boolean>;
  /**
   * Database handle. READ ONLY at the session level in --dry mode.
   * Reads are always permitted — enumerating targets requires them.
   */
  sql: Sql;
  log: (message: string) => void;
  /**
   * Record a target this run would act on. In --dry this is the entire output;
   * in the other modes it becomes the run summary. Always call it, so
   * `--dry` and the real run enumerate through the same code path — a dry-run
   * preview produced by a separate branch is a preview of that branch.
   */
  plan: (target: string) => void;
  /** The prompt version stamped into every provenance row this run writes. */
  promptVersion: string;
}

export interface DryContext extends BaseContext {
  mode: "dry";
  /** Absent by design: --dry makes no API calls. */
  generate?: undefined;
}

export interface StageContext extends BaseContext {
  mode: "stage";
  /**
   * One structured generation call, billed to the run's budget. Throws
   * `BudgetExceededError` once the cap is passed.
   */
  generate: <T>(
    args: Omit<GenerateArgs<T>, "client" | "model"> & { model?: string },
  ) => Promise<GenerateResult<T>>;
  model: string;
}

export interface LiveContext extends BaseContext {
  mode: "live";
  /** Absent by design: --live promotes, it does not generate. */
  generate?: undefined;
}

export type JobContext = DryContext | StageContext | LiveContext;

export interface JobDefinition<TSummary = unknown> {
  /** Matches the file name, and is what lands in `job_runs.job`. */
  name: string;
  description: string;
  run: (ctx: JobContext) => Promise<TSummary>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Argument parsing
// ─────────────────────────────────────────────────────────────────────────────

export interface ParsedArgs {
  mode: JobMode;
  rest: Record<string, string | boolean>;
}

/**
 * Parse `--mode`-style flags.
 *
 * The default is `dry`. That direction matters: a missing flag must produce the
 * harmless mode, never the expensive or irreversible one. Two mode flags at
 * once is an error rather than last-one-wins, because `--stage --live` has no
 * defensible interpretation and guessing at one is how the wrong thing runs.
 */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const rest: Record<string, string | boolean> = {};
  const modes: JobMode[] = [];

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === undefined || !a.startsWith("--")) continue;
    const body = a.slice(2);

    if ((JOB_MODES as readonly string[]).includes(body)) {
      modes.push(body as JobMode);
      continue;
    }

    const eq = body.indexOf("=");
    if (eq !== -1) {
      rest[body.slice(0, eq)] = body.slice(eq + 1);
      continue;
    }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      rest[body] = next;
      i++;
    } else {
      rest[body] = true;
    }
  }

  if (modes.length > 1) {
    throw new Error(
      `conflicting modes: ${modes.map((m) => `--${m}`).join(" ")}. Pass exactly one of ` +
        `--dry, --stage or --live.`,
    );
  }

  return { mode: modes[0] ?? "dry", rest };
}

// ─────────────────────────────────────────────────────────────────────────────
// The harness
// ─────────────────────────────────────────────────────────────────────────────

export interface RunResult {
  jobRunId: string;
  ok: boolean;
  usage: Usage;
  planned: string[];
  error?: string;
}

export async function runJob(
  def: JobDefinition,
  argv: readonly string[] = process.argv.slice(2),
): Promise<RunResult> {
  const { mode, rest } = parseArgs(argv);
  const promptVersion = process.env["CONTENT_PROMPT_VERSION"] ?? "v1";

  const log = (m: string): void => {
    process.stdout.write(`[${def.name}:${mode}] ${m}\n`);
  };

  // Bookkeeping connection. Always writable — it owns the job_runs row, which
  // is written in every mode including dry.
  const book = createClient({ max: 1 });
  // The job's own connection. Read-only in dry mode, enforced by Postgres.
  const sql =
    mode === "dry"
      ? createClient({ max: 2 })
      : // Same pool settings; separated so the read-only session characteristic
        // below can never be applied to the bookkeeping connection.
        createClient({ max: 5 });

  if (mode === "dry") {
    // Session-level, so it survives every transaction the job opens. Any
    // INSERT/UPDATE/DELETE now fails with 25006 "cannot execute ... in a
    // read-only transaction". The guarantee is the database's, not ours.
    await sql`SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY`;
    log("connection is READ ONLY — no API calls and no writes are possible");
  }

  const planned: string[] = [];
  const plan = (target: string): void => {
    planned.push(target);
    if (mode === "dry") log(`would process: ${target}`);
  };

  const budget = new BudgetTracker(budgetCapFromEnv(), pricingFromEnv());

  const [row] = await book`
    INSERT INTO public.job_runs (job, mode, args)
    VALUES (${def.name}, ${mode}, ${book.json({ ...rest })})
    RETURNING id
  `;
  const jobRunId = String((row as { id: string }).id);
  log(`job_run ${jobRunId}`);

  const base: BaseContext = { mode, jobRunId, args: rest, sql, log, plan, promptVersion };

  let ctx: JobContext;
  let model: string | undefined;

  if (mode === "stage") {
    const cfg = configFromEnv();
    const client = createOpenRouter(cfg);
    model = cfg.model;
    ctx = {
      ...base,
      mode: "stage",
      model: cfg.model,
      generate: async (args) => {
        // Enforced BEFORE the call, using the spend already recorded. The
        // overshoot is bounded by one call.
        budget.assertWithinBudget();
        try {
          const res = await generate({ ...args, client, model: args.model ?? cfg.model });
          budget.record(res.inputTokens, res.outputTokens, res.reportedCostUsd);
          return res;
        } catch (e) {
          // A failed call is still a billed call when the provider charged for
          // it. Bill it, or the budget under-reports precisely on the runs that
          // are going wrong.
          const usage = (e as { usage?: { inputTokens: number; outputTokens: number } }).usage;
          if (usage) budget.record(usage.inputTokens, usage.outputTokens);
          throw e;
        }
      },
    };
  } else if (mode === "live") {
    ctx = { ...base, mode: "live" };
  } else {
    ctx = { ...base, mode: "dry" };
  }

  let ok = false;
  let summary: unknown = {};
  let errorText: string | undefined;

  try {
    summary = (await def.run(ctx)) ?? {};
    ok = true;
  } catch (e) {
    const err = e as Error;
    errorText =
      err instanceof BudgetExceededError
        ? err.message
        : `${err.name}: ${err.message}${err.stack ? `\n${err.stack}` : ""}`;
    log(`FAILED — ${err.message}`);
  }

  const usage = budget.usage();

  // The CHECK constraints on job_runs will reject a dry or live run that
  // recorded spend. That rejection is the alarm, so let it through rather than
  // swallowing it: it means a mode boundary leaked.
  await book`
    UPDATE public.job_runs
       SET finished_at = now(),
           ok = ${ok},
           summary = ${book.json({
             ...(summary as Record<string, unknown>),
             planned: planned.length,
             calls: budget.callCount(),
           })},
           input_tokens = ${usage.inputTokens},
           output_tokens = ${usage.outputTokens},
           cost_usd = ${usage.costUsd.toFixed(6)},
           model = ${model ?? null},
           error = ${errorText ?? null}
     WHERE id = ${jobRunId}
  `;

  log(`${ok ? "ok" : "failed"} — ${planned.length} target(s), ${budget.describe()}`);
  await postWebhook(def.name, mode, jobRunId, ok, planned.length, budget.describe(), errorText);

  await sql.end({ timeout: 5 });
  await book.end({ timeout: 5 });

  return {
    jobRunId,
    ok,
    usage,
    planned,
    ...(errorText ? { error: errorText } : {}),
  };
}

/**
 * Post a one-line run summary, if a webhook is configured.
 *
 * Never throws. A monitoring side-channel that can fail a content run has
 * inverted the priority: the run's result is already durably in `job_runs`,
 * and that is the record that matters.
 */
async function postWebhook(
  job: string,
  mode: JobMode,
  jobRunId: string,
  ok: boolean,
  targets: number,
  spend: string,
  error?: string,
): Promise<void> {
  const url = process.env["JOB_WEBHOOK_URL"];
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        text:
          `${ok ? "✅" : "❌"} \`${job}\` --${mode} — ${targets} target(s), ${spend}` +
          (error ? `\n${error.split("\n")[0]}` : ""),
        job,
        mode,
        jobRunId,
        ok,
      }),
      signal: AbortSignal.timeout(5_000),
    });
  } catch (e) {
    process.stderr.write(`[${job}] webhook failed (ignored): ${(e as Error).message}\n`);
  }
}

/**
 * Entry point for a job module run directly. Exits non-zero on failure so CI
 * and the GitHub Actions workflow fail loudly.
 */
export async function main(def: JobDefinition): Promise<void> {
  try {
    const result = await runJob(def);
    process.exit(result.ok ? 0 : 1);
  } catch (e) {
    process.stderr.write(`fatal: ${(e as Error).message}\n`);
    process.exit(1);
  }
}
