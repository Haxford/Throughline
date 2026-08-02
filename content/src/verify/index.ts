/**
 * The verification gate.
 *
 * Generated content is not trusted (docs/PRD.md §6). Every factual claim in a
 * Domain 1 artefact is RECOMPUTED here and compared against what the model
 * asserted. A failure blocks promotion. There is no override — unlike the
 * plagiarism flag, which a named human can knowingly override, a verifier
 * failure means the content is factually wrong, and there is no reviewer
 * judgement that makes a /26 have 64 usable hosts.
 *
 * ── Why generators are asked to declare their claims ─────────────────────────
 * Verifying arbitrary prose means parsing arbitrary prose, and a parser strict
 * enough to be useful produces false failures while a loose one misses things.
 * So the generation schemas require every checkable assertion to ALSO appear as
 * structured `claims`, and this module verifies those. Prose scanning
 * (`scanProseForPortClaims`) runs as a second, weaker pass to catch claims the
 * model made in prose but forgot to declare.
 *
 * The consequence is deliberate: a model that declares no claims gets no
 * verification, so `requireClaims` makes that a failure for artefact types where
 * factual content is the entire point.
 */
import { verifyIpv4Claim, type Ipv4Claim } from "./ipv4.js";
import { verifyMediaClaim, type MediaClaim } from "./media.js";
import { verifyOsiClaim, type OsiClaim } from "./osi.js";
import { scanProseForPortClaims, verifyPortClaim, type PortClaim } from "./ports.js";

export * from "./ipv4.js";
export * from "./media.js";
export * from "./osi.js";
export * from "./ports.js";

/**
 * The structured claims a generated artefact declares about itself. Every field
 * is optional; an artefact about VLANs declares no IPv4 claims.
 */
export interface ArtefactClaims {
  ipv4?: Ipv4Claim[];
  ports?: PortClaim[];
  osi?: OsiClaim[];
  media?: MediaClaim[];
}

export interface VerifierReport {
  passed: boolean;
  /** Total individual comparisons made. Zero is suspicious and is reported. */
  totalChecks: number;
  byVerifier: Record<string, { passed: boolean; checks: number; failures: unknown[] }>;
  /** Human-readable failure lines, for the reviewer queue and the job log. */
  messages: string[];
  /** Port numbers mentioned in prose that no declared claim accounted for. */
  unparsedPortMentions: number[];
}

export interface VerifyOptions {
  /** Prose to scan as a second pass. Usually the lesson body or question stem. */
  prose?: string;
  /**
   * Fail when the artefact declared nothing to check. Correct for lessons,
   * questions and tutor cards, whose entire purpose is factual content; wrong
   * for a hint ladder, which is pedagogy rather than assertion.
   */
  requireClaims?: boolean;
}

export function verifyArtefact(
  claims: ArtefactClaims,
  opts: VerifyOptions = {},
): VerifierReport {
  const byVerifier: VerifierReport["byVerifier"] = {};
  const messages: string[] = [];
  let totalChecks = 0;

  const run = <C, R extends { passed: boolean; checks: number; failures: unknown[] }>(
    name: string,
    items: C[] | undefined,
    fn: (c: C) => R,
    describe: (f: never) => string,
  ): void => {
    if (!items || items.length === 0) return;
    let passed = true;
    let checks = 0;
    const failures: unknown[] = [];
    for (const item of items) {
      const r = fn(item);
      checks += r.checks;
      if (!r.passed) {
        passed = false;
        failures.push(...r.failures);
        for (const f of r.failures) messages.push(`[${name}] ${describe(f as never)}`);
      }
    }
    totalChecks += checks;
    byVerifier[name] = { passed, checks, failures };
  };

  run(
    "ipv4",
    claims.ipv4,
    verifyIpv4Claim,
    (f: { field: string; claimed: unknown; actual: unknown }) =>
      `${f.field}: claimed ${JSON.stringify(f.claimed)}, computed ${JSON.stringify(f.actual)}`,
  );

  run(
    "ports",
    claims.ports,
    verifyPortClaim,
    (f: { reason: string }) => f.reason,
  );

  run("osi", claims.osi, verifyOsiClaim, (f: { reason: string }) => f.reason);

  run("media", claims.media, verifyMediaClaim, (f: { reason: string }) => f.reason);

  // Second pass: prose the model wrote but did not declare.
  let unparsedPortMentions: number[] = [];
  if (opts.prose) {
    const scan = scanProseForPortClaims(opts.prose);
    unparsedPortMentions = scan.unparsedPortMentions;
    const proseFailures = scan.results.filter((r) => !r.passed);
    if (proseFailures.length > 0) {
      const existing = byVerifier["ports"] ?? { passed: true, checks: 0, failures: [] };
      byVerifier["ports"] = {
        passed: false,
        checks: existing.checks + scan.results.length,
        failures: [...existing.failures, ...proseFailures],
      };
      totalChecks += scan.results.length;
      for (const f of proseFailures) {
        messages.push(`[ports/prose] ${f.protocol} port ${f.port}: ${f.reason ?? "incorrect"}`);
      }
    } else {
      totalChecks += scan.results.length;
    }
  }

  let passed = Object.values(byVerifier).every((v) => v.passed);

  if (opts.requireClaims && totalChecks === 0) {
    passed = false;
    messages.push(
      "[gate] the artefact declared no verifiable claims. An artefact whose factual content " +
        "cannot be checked cannot be promoted — declare its claims in the `claims` field.",
    );
  }

  return { passed, totalChecks, byVerifier, messages, unparsedPortMentions };
}
