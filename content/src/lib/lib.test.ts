/**
 * Tests for the harness pieces that need no database.
 *
 * The mode boundary itself (--dry cannot write, --live cannot generate) is
 * partly enforced by the type system and partly by Postgres, so it is tested
 * against a real database by `jobs/verify-security.ts`. What is testable here
 * is everything that decides WHICH mode runs and WHAT it costs — and the
 * plagiarism gate, which is pure text.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import {
  BudgetExceededError,
  BudgetTracker,
  budgetCapFromEnv,
  estimateCostUsd,
} from "./budget.js";
import { keepKnown } from "./openrouter.js";
import { parseArgs } from "./runner.js";
import {
  DEFAULT_MAX_JACCARD,
  DEFAULT_MAX_RUN,
  jaccard,
  longestSharedRun,
  normalizeWords,
  scoreSimilarity,
  shingles,
  thresholdsFromEnv,
} from "./similarity.js";

// ═════════════════════════════════════════════════════════════════════════════
// The environment contract
// ═════════════════════════════════════════════════════════════════════════════

describe("environment contract", () => {
  const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
  const srcRoot = fileURLToPath(new URL("..", import.meta.url));

  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = join(dir, e.name);
      if (e.isDirectory()) return walk(p);
      return e.isFile() && p.endsWith(".ts") ? [p] : [];
    });

  const documented = new Set(
    readFileSync(join(repoRoot, ".env.example"), "utf8")
      .split("\n")
      .map((l) => /^([A-Z][A-Z0-9_]*)=/.exec(l)?.[1])
      .filter((k): k is string => k !== undefined),
  );

  // Every `env["NAME"]` the pipeline reads.
  const read = new Map<string, string>();
  for (const file of walk(srcRoot)) {
    if (file.endsWith(".test.ts")) continue; // tests inject their own env
    for (const m of readFileSync(file, "utf8").matchAll(/env\["([A-Z][A-Z0-9_]*)"\]/g)) {
      if (m[1]) read.set(m[1], file.slice(repoRoot.length));
    }
  }

  it("finds the variables it is meant to be checking", () => {
    // Guards the test itself. If the scan regex stops matching, the assertion
    // below passes vacuously and the check silently stops protecting anything.
    assert.ok(read.size >= 5, `only found ${read.size} env reads — is the scan broken?`);
    assert.ok(read.has("OPENROUTER_API_KEY"));
  });

  it("documents in .env.example every variable the code reads", () => {
    // This is the hanko failure, mechanised. An undocumented `PRICE_*_GBP`
    // there caused a live price mismatch that nobody could see by reading
    // either file alone.
    const undocumented = [...read.entries()]
      .filter(([name]) => !documented.has(name))
      .map(([name, file]) => `${name} (read by ${file})`);
    assert.deepEqual(undocumented, [], `undocumented environment variables:\n${undocumented.join("\n")}`);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Argument parsing — the default must be the harmless mode
// ═════════════════════════════════════════════════════════════════════════════

describe("parseArgs", () => {
  it("defaults to dry when no mode is given", () => {
    // The single most important assertion in this file. A missing flag must
    // never mean "generate" or "promote".
    assert.equal(parseArgs([]).mode, "dry");
    assert.equal(parseArgs(["--objective", "1.4"]).mode, "dry");
  });

  it("accepts each mode explicitly", () => {
    assert.equal(parseArgs(["--dry"]).mode, "dry");
    assert.equal(parseArgs(["--stage"]).mode, "stage");
    assert.equal(parseArgs(["--live"]).mode, "live");
  });

  it("refuses two modes rather than guessing", () => {
    // Last-one-wins would make `--stage --live` silently promote.
    assert.throws(() => parseArgs(["--stage", "--live"]), /conflicting modes/);
    assert.throws(() => parseArgs(["--dry", "--stage"]), /conflicting modes/);
  });

  it("parses both --key value and --key=value", () => {
    assert.deepEqual(parseArgs(["--objective", "1.4"]).rest, { objective: "1.4" });
    assert.deepEqual(parseArgs(["--objective=1.4"]).rest, { objective: "1.4" });
  });

  it("treats a valueless flag as boolean true", () => {
    assert.deepEqual(parseArgs(["--force", "--stage"]).rest, { force: true });
  });

  it("does not swallow a following flag as a value", () => {
    const { mode, rest } = parseArgs(["--verbose", "--stage"]);
    assert.equal(mode, "stage");
    assert.equal(rest["verbose"], true);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Budget
// ═════════════════════════════════════════════════════════════════════════════

describe("budget", () => {
  const pricing = { inputPerMTok: 3, outputPerMTok: 15 };

  it("estimates cost per million tokens", () => {
    assert.equal(estimateCostUsd(1_000_000, 0, pricing), 3);
    assert.equal(estimateCostUsd(0, 1_000_000, pricing), 15);
    assert.equal(estimateCostUsd(500_000, 100_000, pricing), 1.5 + 1.5);
  });

  it("prefers the provider's reported cost over the local estimate", () => {
    // The provider figure accounts for the specific upstream, caching and any
    // discount. It is what we are billed, so it wins.
    const b = new BudgetTracker(10, pricing);
    b.record(1_000_000, 0, 0.42);
    assert.equal(b.usage().costUsd, 0.42);
  });

  it("falls back to the estimate when no cost is reported", () => {
    const b = new BudgetTracker(10, pricing);
    b.record(1_000_000, 0);
    assert.equal(b.usage().costUsd, 3);
  });

  it("aborts once the cap is passed rather than warning", () => {
    const b = new BudgetTracker(1, pricing);
    b.record(0, 0, 0.5);
    assert.doesNotThrow(() => b.assertWithinBudget());
    b.record(0, 0, 0.75); // now $1.25 against a $1.00 cap
    assert.throws(() => b.assertWithinBudget(), BudgetExceededError);
  });

  it("accumulates tokens across calls", () => {
    const b = new BudgetTracker(10, pricing);
    b.record(100, 200, 0.01);
    b.record(300, 400, 0.01);
    assert.deepEqual(b.usage(), { inputTokens: 400, outputTokens: 600, costUsd: 0.02 });
    assert.equal(b.callCount(), 2);
  });

  it("treats a malformed cap as the default, never as unlimited", () => {
    // A typo in the environment must not remove the guard rail.
    assert.equal(budgetCapFromEnv({ CONTENT_JOB_BUDGET_USD: "banana" }), 2.0);
    assert.equal(budgetCapFromEnv({ CONTENT_JOB_BUDGET_USD: "" }), 2.0);
    assert.equal(budgetCapFromEnv({ CONTENT_JOB_BUDGET_USD: "-5" }), 2.0);
    assert.equal(budgetCapFromEnv({}), 2.0);
    assert.equal(budgetCapFromEnv({ CONTENT_JOB_BUDGET_USD: "0.50" }), 0.5);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Fixed vocabularies — dropped, never coerced
// ═════════════════════════════════════════════════════════════════════════════

describe("keepKnown", () => {
  it("drops out-of-vocabulary values and reports them", () => {
    const vocab = ["subnet-mask-confusion", "off-by-one-host-count"] as const;
    const r = keepKnown(["subnet-mask-confusion", "confuses-the-mask"], vocab);
    assert.deepEqual(r.kept, ["subnet-mask-confusion"]);
    assert.deepEqual(r.dropped, ["confuses-the-mask"]);
  });

  it("does not fuzzy-match a near miss into a valid code", () => {
    // A coerced misconception code is a wrong tutor diagnosis delivered with
    // full confidence, and it is untraceable afterwards because the record
    // shows a valid code. Dropping is visibly lossy; coercing is invisibly
    // wrong.
    const vocab = ["subnet-mask-confusion"] as const;
    const r = keepKnown(["subnet_mask_confusion", "Subnet-Mask-Confusion"], vocab);
    assert.deepEqual(r.kept, []);
    assert.equal(r.dropped.length, 2);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Plagiarism gate
// ═════════════════════════════════════════════════════════════════════════════

describe("similarity primitives", () => {
  it("normalises away punctuation and case", () => {
    assert.deepEqual(normalizeWords("Wi-Fi 6 (802.11ax)!"), ["wi", "fi", "6", "802", "11ax"]);
  });

  it("builds overlapping n-grams", () => {
    assert.deepEqual([...shingles(["a", "b", "c", "d"], 2)], ["a b", "b c", "c d"]);
  });

  it("does not exempt short text by returning an empty shingle set", () => {
    // An empty set scores 0 against everything, which would let anything
    // shorter than the shingle width through the gate untested.
    const s = shingles(["a", "b"], 5);
    assert.equal(s.size, 1);
    assert.deepEqual([...s], ["a b"]);
  });

  it("computes Jaccard overlap", () => {
    assert.equal(jaccard(new Set(["a", "b"]), new Set(["a", "b"])), 1);
    assert.equal(jaccard(new Set(["a"]), new Set(["b"])), 0);
    assert.equal(jaccard(new Set(["a", "b"]), new Set(["b", "c"])), 1 / 3);
    assert.equal(jaccard(new Set(), new Set()), 0);
  });

  it("finds the longest run of consecutive shared words", () => {
    assert.equal(longestSharedRun(["a", "b", "c", "d"], ["x", "b", "c", "y"]), 2);
    assert.equal(longestSharedRun(["a", "b"], ["c", "d"]), 0);
    assert.equal(longestSharedRun([], ["a"]), 0);
  });

  it("is symmetric regardless of argument order", () => {
    // The implementation swaps the arrays to keep the rolling row small; that
    // optimisation must not change the answer.
    const a = normalizeWords("the quick brown fox jumps over the lazy dog today");
    const b = normalizeWords("a quick brown fox jumps over");
    assert.equal(longestSharedRun(a, b), longestSharedRun(b, a));
    assert.equal(longestSharedRun(a, b), 5);
  });
});

describe("plagiarism gate", () => {
  // A representative sentence in the register of a real objectives document.
  const SOURCE =
    "Compare and contrast transmission media and transceivers, including wireless, " +
    "satellite, copper, fiber, and the connector types associated with each.";

  it("flags a verbatim lift of a source sentence", () => {
    const score = scoreSimilarity(SOURCE, [SOURCE]);
    assert.equal(score.flagged, true);
    assert.ok(score.longestRun >= DEFAULT_MAX_RUN);
    assert.ok(score.jaccard >= DEFAULT_MAX_JACCARD);
    assert.equal(score.reasons.length, 2, "both signals should trip on an exact copy");
  });

  it("flags a short verbatim lift buried in original prose", () => {
    // This is the case the run-length signal exists for: Jaccard is low
    // because the text is mostly original, but a phrase was still copied.
    const generated =
      "Choosing a cable is mostly about distance and interference. You will need to " +
      "compare and contrast transmission media and transceivers, including wireless, " +
      "satellite before you can size a run properly. Most office runs are short enough " +
      "that the decision comes down to cost and how much noise the environment throws at " +
      "the cable, which is a different question entirely from raw bandwidth headroom.";
    const score = scoreSimilarity(generated, [SOURCE]);
    assert.equal(score.flagged, true);
    assert.ok(score.longestRun >= DEFAULT_MAX_RUN, `longestRun was ${score.longestRun}`);
    assert.ok(
      score.reasons.some((r) => r.includes("verbatim lift")),
      "the run-length signal should be the one that trips",
    );
  });

  it("passes genuinely original teaching prose about the same objective", () => {
    // The gate must distinguish "covers the objective" from "is the objective,
    // retyped". If this ever starts failing, the thresholds are wrong, and a
    // gate that flags everything gets overridden by reflex — which is worse
    // than no gate, because the overrides carry a reviewer's name.
    const generated =
      "Copper is cheap and easy to terminate, but it fades fast and picks up noise from " +
      "anything electrical nearby. Glass costs more up front and needs careful handling, " +
      "though it carries a signal for kilometres without caring what is humming next to " +
      "it. Pick based on how far the signal has to go and what is in the way.";
    const score = scoreSimilarity(generated, [SOURCE]);
    assert.equal(score.flagged, false, JSON.stringify(score));
  });

  it("scores against the worst source, not the average", () => {
    // Original with respect to nine sources and copied from the tenth is
    // copied. Averaging would dilute the one that matters.
    const innocuous = "Configure a switch port for an access VLAN.";
    const score = scoreSimilarity(SOURCE, [innocuous, innocuous, innocuous, SOURCE]);
    assert.equal(score.flagged, true);
  });

  it("does not flag when there are no sources to copy from", () => {
    // Procedural items — generated subnetting questions — have no source text.
    // They must not be flagged, and their provenance records NULL similarity.
    const score = scoreSimilarity("What is the network address of 10.1.2.3/26?", []);
    assert.equal(score.flagged, false);
    assert.equal(score.longestRun, 0);
    assert.equal(score.jaccard, 0);
  });

  it("respects overridden thresholds", () => {
    const score = scoreSimilarity(SOURCE, [SOURCE], { maxRun: 1000, maxJaccard: 1.01 });
    assert.equal(score.flagged, false);
  });

  it("falls back to the defaults rather than disabling the gate on a bad value", () => {
    // A typo in the environment must never be the reason a copyright control
    // stopped running.
    assert.deepEqual(thresholdsFromEnv({ SIMILARITY_MAX_RUN: "banana" }).maxRun, DEFAULT_MAX_RUN);
    assert.deepEqual(thresholdsFromEnv({ SIMILARITY_MAX_JACCARD: "" }).maxJaccard, DEFAULT_MAX_JACCARD);
    assert.deepEqual(thresholdsFromEnv({ SIMILARITY_MAX_RUN: "0" }).maxRun, DEFAULT_MAX_RUN);
    assert.deepEqual(thresholdsFromEnv({ SIMILARITY_MAX_RUN: "12" }).maxRun, 12);
  });
});
