/**
 * Per-run spend accounting and the hard cap.
 *
 * docs/PRD.md budgets <£7 of generation per certification. hanko recorded no
 * token or cost data at all, so its actual spend was only knowable from
 * provider invoices, after the fact, aggregated across every job. With a
 * 60-exam backlog that is not a reporting inconvenience — it is the difference
 * between a viable unit economic model and an unknown one.
 *
 * Two things happen here:
 *   1. Every call's tokens and cost are accumulated and written to `job_runs`.
 *   2. A run that exceeds its cap STOPS. It does not warn and continue.
 *
 * ── Why the cap aborts rather than warns ─────────────────────────────────────
 * The failure this guards against is a prompt bug that loops, or a model that
 * returns 8k tokens of apology per call. Both are cheap to fix and expensive to
 * run. A warning in a log nobody reads until morning is how a £2 job becomes a
 * £400 one. Aborting mid-run is safe here precisely because generation writes
 * `staged` rows: a half-finished run leaves reviewable content and a `job_runs`
 * row with `ok = false`, and re-running it costs nothing but the remainder.
 */

/**
 * Per-million-token USD prices, used when the provider does not return a cost.
 *
 * OpenRouter DOES report actual spend on the generation endpoint, and that
 * figure is authoritative — it accounts for the specific upstream provider,
 * caching and any discount. These are the fallback for when it is absent, and
 * they are deliberately env-configurable so a price change does not require a
 * deploy to be recorded accurately.
 */
export interface ModelPricing {
  inputPerMTok: number;
  outputPerMTok: number;
}

export function pricingFromEnv(env: NodeJS.ProcessEnv = process.env): ModelPricing {
  // Names must match .env.example exactly. hanko shipped a live price mismatch
  // because a variable the code read was never documented, and nobody could see
  // the two had drifted apart. The "environment contract" test in lib.test.ts
  // asserts this correspondence mechanically, because reviewing for it by eye
  // is precisely what failed there.
  const num = (v: string | undefined): number => {
    const n = Number(v ?? "0");
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  return {
    inputPerMTok: num(env["OPENROUTER_FALLBACK_INPUT_USD_PER_MTOK"]),
    outputPerMTok: num(env["OPENROUTER_FALLBACK_OUTPUT_USD_PER_MTOK"]),
  };
}

export function estimateCostUsd(
  inputTokens: number,
  outputTokens: number,
  pricing: ModelPricing,
): number {
  return (
    (inputTokens / 1_000_000) * pricing.inputPerMTok +
    (outputTokens / 1_000_000) * pricing.outputPerMTok
  );
}

/** Thrown when a run would exceed its cap. Caught by the runner, which closes
 *  the `job_runs` row with `ok = false` and the spend so far. */
export class BudgetExceededError extends Error {
  constructor(
    readonly spentUsd: number,
    readonly capUsd: number,
    readonly calls: number,
  ) {
    super(
      `budget exceeded: $${spentUsd.toFixed(4)} spent over ${calls} call(s), cap is ` +
        `$${capUsd.toFixed(2)}. Nothing generated so far is lost — it is staged and ` +
        `reviewable. Raise CONTENT_JOB_BUDGET_USD deliberately, or narrow the run's scope.`,
    );
    this.name = "BudgetExceededError";
  }
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

/**
 * Accumulates usage across a run and enforces the cap.
 *
 * Deliberately not a singleton. One instance per job run, owned by the runner,
 * so two jobs in the same process cannot corrupt each other's accounting — and
 * so a test can construct one with a £0.01 cap and assert the abort.
 */
export class BudgetTracker {
  private inputTokens = 0;
  private outputTokens = 0;
  private costUsd = 0;
  private calls = 0;

  constructor(
    private readonly capUsd: number,
    private readonly pricing: ModelPricing,
  ) {}

  /**
   * Record one call. `reportedCostUsd` is OpenRouter's own figure when present;
   * it wins over the local estimate, because it is what we are actually billed.
   */
  record(inputTokens: number, outputTokens: number, reportedCostUsd?: number): void {
    this.inputTokens += inputTokens;
    this.outputTokens += outputTokens;
    this.costUsd +=
      reportedCostUsd !== undefined && Number.isFinite(reportedCostUsd) && reportedCostUsd > 0
        ? reportedCostUsd
        : estimateCostUsd(inputTokens, outputTokens, this.pricing);
    this.calls++;
  }

  /**
   * Throw if the cap is blown.
   *
   * Called AFTER recording, not before: we cannot know a call's cost until it
   * returns, so the cap is enforced on the next call rather than predictively.
   * The overshoot is bounded by one call, which is a fraction of a cent.
   */
  assertWithinBudget(): void {
    if (this.capUsd > 0 && this.costUsd > this.capUsd) {
      throw new BudgetExceededError(this.costUsd, this.capUsd, this.calls);
    }
  }

  usage(): Usage {
    return {
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      costUsd: this.costUsd,
    };
  }

  callCount(): number {
    return this.calls;
  }

  /** For the run summary line. */
  describe(): string {
    return (
      `${this.calls} call(s), ${this.inputTokens} in / ${this.outputTokens} out tokens, ` +
      `$${this.costUsd.toFixed(4)}`
    );
  }
}

export function budgetCapFromEnv(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env["CONTENT_JOB_BUDGET_USD"];
  const n = Number(raw ?? "2.00");
  // A malformed cap must not read as "unlimited". Fall back to the documented
  // default rather than to 0, which this class treats as "no cap".
  return Number.isFinite(n) && n > 0 ? n : 2.0;
}
