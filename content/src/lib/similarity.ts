/**
 * The plagiarism gate — two independent similarity signals.
 *
 * docs/LEGAL.md §2 is unambiguous: we never reproduce exam questions, and all
 * content is generated from the PUBLISHED objectives. The objectives document
 * is copyrighted by CompTIA. We are allowed to teach to it; we are not allowed
 * to reproduce it. The line between "covers objective 1.4" and "is objective
 * 1.4, retyped" is exactly what this module measures.
 *
 * ── Why two signals, not one ─────────────────────────────────────────────────
 * They fail in different directions, which is the entire point of running both:
 *
 *   - `longestSharedRun` catches a short verbatim LIFT inside otherwise
 *     original prose. A 200-word lesson that quotes one 12-word phrase from the
 *     source has a tiny Jaccard score and is still a copy of that phrase.
 *   - `jaccard` over 5-grams catches wholesale PARAPHRASE — text that reuses
 *     the source's vocabulary and structure throughout while never repeating a
 *     long enough run to trip the first signal.
 *
 * Either signal tripping flags the row. A gate that required both would pass
 * every text that defeats one of them, which is every text that matters.
 *
 * ── The difference from hanko ────────────────────────────────────────────────
 * hanko computed these numbers, flagged, and moved on — the flag was advisory.
 * Here the flag is a hard block: `content_provenance.flagged` is checked by a
 * database trigger (`enforce_flagged_override`, migration 0004) on every
 * attempt to set `review_status = 'approved'`. Promoting a flagged row requires
 * a named human in `flag_override_by` and a written reason. That is the
 * evidence trail LEGAL §2 asks for, and it cannot be forgotten, because it is
 * not a policy — it is a constraint.
 */

/** Trip either of these and the row is flagged. Inherited from hanko, where
 *  they were tuned against real catalogue text. */
export const DEFAULT_MAX_RUN = 8;
export const DEFAULT_MAX_JACCARD = 0.2;

/** n-gram width for the Jaccard signal. */
const SHINGLE_N = 5;

/**
 * Words, lowercased, stripped of punctuation.
 *
 * Normalisation is deliberately aggressive: the question is whether the IDEAS
 * and PHRASING were copied, and "Wi-Fi 6 (802.11ax)" vs "wi fi 6 802.11ax"
 * is not a meaningful difference for that question. Under-normalising lets a
 * copy escape by changing punctuation, which is not authorship.
 */
export function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

/** Overlapping n-grams as joined strings, for set comparison. */
export function shingles(words: string[], n: number = SHINGLE_N): Set<string> {
  const out = new Set<string>();
  if (words.length < n) {
    // Too short to shingle at width n. Treat the whole thing as one shingle
    // rather than returning an empty set — an empty set scores 0 against
    // everything, which would silently exempt short text from the gate.
    if (words.length > 0) out.add(words.join(" "));
    return out;
  }
  for (let i = 0; i + n <= words.length; i++) out.add(words.slice(i, i + n).join(" "));
  return out;
}

/** |A ∩ B| / |A ∪ B|. 0 when both are empty. */
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let intersection = 0;
  // Iterate the smaller set; membership tests are O(1) either way.
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const s of small) if (large.has(s)) intersection++;
  return intersection / (a.size + b.size - intersection);
}

/**
 * Length of the longest run of consecutive words appearing in both texts.
 *
 * Classic longest-common-substring DP over word arrays, with a rolling row so
 * memory is O(min(n, m)) rather than O(n·m) — the source corpus is the whole
 * objectives document, and the full matrix for a long lesson against it is
 * large enough to matter when this runs once per generated artefact.
 */
export function longestSharedRun(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  // Keep the inner (rolling) dimension small.
  const [outer, inner] = a.length >= b.length ? [a, b] : [b, a];

  let prev = new Uint32Array(inner.length + 1);
  let curr = new Uint32Array(inner.length + 1);
  let best = 0;

  for (let i = 1; i <= outer.length; i++) {
    for (let j = 1; j <= inner.length; j++) {
      if (outer[i - 1] === inner[j - 1]) {
        const run = (prev[j - 1] ?? 0) + 1;
        curr[j] = run;
        if (run > best) best = run;
      } else {
        curr[j] = 0;
      }
    }
    // Swap and clear, rather than reallocating each row.
    const tmp = prev;
    prev = curr;
    curr = tmp;
    curr.fill(0);
  }

  return best;
}

export interface SimilarityScore {
  longestRun: number;
  jaccard: number;
  /** Either threshold exceeded. */
  flagged: boolean;
  /** Which signal(s) tripped, for the reviewer queue. */
  reasons: string[];
}

export interface SimilarityOptions {
  maxRun?: number;
  maxJaccard?: number;
}

/**
 * Thresholds from the environment, falling back to the defaults above.
 *
 * A malformed value falls back rather than disabling the gate. A typo in the
 * environment must never be the reason a copyright control stopped running —
 * that is a legal control (docs/LEGAL.md §2), not a tunable.
 */
export function thresholdsFromEnv(env: NodeJS.ProcessEnv = process.env): Required<SimilarityOptions> {
  const run = Number(env["SIMILARITY_MAX_RUN"]);
  const jac = Number(env["SIMILARITY_MAX_JACCARD"]);
  return {
    maxRun: Number.isFinite(run) && run > 0 ? run : DEFAULT_MAX_RUN,
    maxJaccard: Number.isFinite(jac) && jac > 0 ? jac : DEFAULT_MAX_JACCARD,
  };
}

/**
 * Score generated text against every source it could have copied from.
 *
 * `sources` is the set of texts the generator was actually shown — the relevant
 * objective's verbatim text, plus anything else fed as context. Scoring against
 * the whole corpus when the model only saw one paragraph produces noise;
 * scoring against nothing produces a gate that never fires.
 *
 * Returns the WORST score across sources. A lesson that is original with
 * respect to nine sources and copied from the tenth is copied.
 */
export function scoreSimilarity(
  generated: string,
  sources: readonly string[],
  opts: SimilarityOptions = {},
): SimilarityScore {
  const env = thresholdsFromEnv();
  const maxRun = opts.maxRun ?? env.maxRun;
  const maxJaccard = opts.maxJaccard ?? env.maxJaccard;

  const genWords = normalizeWords(generated);
  const genShingles = shingles(genWords);

  let longestRun = 0;
  let worstJaccard = 0;

  for (const source of sources) {
    const srcWords = normalizeWords(source);
    const run = longestSharedRun(genWords, srcWords);
    if (run > longestRun) longestRun = run;
    const j = jaccard(genShingles, shingles(srcWords));
    if (j > worstJaccard) worstJaccard = j;
  }

  const reasons: string[] = [];
  if (longestRun >= maxRun) {
    reasons.push(
      `longest shared word run is ${longestRun} (threshold ${maxRun}) — a verbatim lift of ` +
        `this length is reproduction, not coverage`,
    );
  }
  if (worstJaccard >= maxJaccard) {
    reasons.push(
      `5-gram Jaccard overlap is ${worstJaccard.toFixed(4)} (threshold ${maxJaccard}) — the text ` +
        `reuses the source's vocabulary and structure throughout`,
    );
  }

  return { longestRun, jaccard: worstJaccard, flagged: reasons.length > 0, reasons };
}

/** hanko's boolean-only shape, for callers that want a pass/fail. */
export function prosePassesGuardrail(
  generated: string,
  sources: readonly string[],
  opts: SimilarityOptions = {},
): boolean {
  return !scoreSimilarity(generated, sources, opts).flagged;
}
