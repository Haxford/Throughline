/**
 * IPv4 / subnetting — objective 1.7.
 *
 * Two jobs, and it is worth being explicit that they are the same code:
 *
 *   1. VERIFIER. Every numeric claim a model makes about a subnet is recomputed
 *      here and compared. A model that says a /26 has 64 usable hosts is caught
 *      by arithmetic, not by a reviewer's attention span.
 *
 *   2. PROCEDURAL GENERATOR (docs/PRD.md §5.5). The same functions produce
 *      infinite provably-correct subnetting questions with zero generation cost,
 *      zero hallucination risk and no plagiarism gate to run — there is no
 *      source text to copy from.
 *
 * Pure, dependency-free, no I/O. Everything is computed on unsigned 32-bit
 * integers via `>>> 0`, because JavaScript's bitwise operators produce SIGNED
 * 32-bit results and every address from 128.0.0.0 upward comes out negative
 * otherwise. That single coercion is the whole reason to be careful here.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Core conversions
// ─────────────────────────────────────────────────────────────────────────────

export function ipToInt(ip: string): number {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) throw new Error(`not an IPv4 address: ${ip}`);
  let out = 0;
  for (const part of parts) {
    // Reject '01', '1e2', '+1', ' 1' — anything Number() would tolerate and a
    // real parser would not.
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) throw new Error(`bad octet "${part}" in ${ip}`);
    const n = Number(part);
    if (n > 255) throw new Error(`octet out of range "${part}" in ${ip}`);
    out = (out << 8) | n;
  }
  return out >>> 0;
}

export function intToIp(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 0xffff_ffff) {
    throw new Error(`not a 32-bit address value: ${n}`);
  }
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
}

export function isValidIpv4(ip: string): boolean {
  try {
    ipToInt(ip);
    return true;
  } catch {
    return false;
  }
}

/** Prefix length → mask integer. `/0` is 0, `/32` is 0xFFFFFFFF. */
export function prefixToMaskInt(prefix: number): number {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    throw new Error(`prefix out of range: /${prefix}`);
  }
  // `<<` is mod-32 in JS, so `-1 << 32` is -1, not 0. /0 must be special-cased.
  return prefix === 0 ? 0 : (0xffff_ffff << (32 - prefix)) >>> 0;
}

export function prefixToMask(prefix: number): string {
  return intToIp(prefixToMaskInt(prefix));
}

/**
 * Mask → prefix length. Rejects non-contiguous masks (255.0.255.0 and the like)
 * rather than silently counting bits: a discontiguous mask is not a CIDR prefix,
 * and treating it as one produces an answer that looks right.
 */
export function maskToPrefix(mask: string): number {
  const n = ipToInt(mask);
  // A contiguous mask has all ones then all zeros, so inverting and adding one
  // gives a power of two (or overflows cleanly at /0 and /32).
  const inverted = ~n >>> 0;
  if (((inverted + 1) & inverted) !== 0) {
    throw new Error(`not a contiguous subnet mask: ${mask}`);
  }
  let prefix = 0;
  for (let bit = 31; bit >= 0; bit--) {
    if ((n & ((1 << bit) >>> 0)) !== 0) prefix++;
    else break;
  }
  return prefix;
}

/** Wildcard (inverse) mask — what ACLs and OSPF network statements take. */
export function prefixToWildcard(prefix: number): string {
  return intToIp(~prefixToMaskInt(prefix) >>> 0);
}

// ─────────────────────────────────────────────────────────────────────────────
// Subnet arithmetic
// ─────────────────────────────────────────────────────────────────────────────

export interface Subnet {
  /** The address as given, which may be a host address rather than the network. */
  address: string;
  prefix: number;
  mask: string;
  wildcard: string;
  network: string;
  broadcast: string;
  /** null at /31 and /32, where the concept does not apply. */
  firstHost: string | null;
  lastHost: string | null;
  /** Total addresses in the block, including network and broadcast. */
  totalAddresses: number;
  /** Assignable host addresses. See the note on /31 and /32 below. */
  usableHosts: number;
}

export function parseCidr(cidr: string): { address: string; prefix: number } {
  const m = /^([0-9.]+)\/([0-9]{1,2})$/.exec(cidr.trim());
  if (!m || !m[1] || !m[2]) throw new Error(`not CIDR notation: ${cidr}`);
  const prefix = Number(m[2]);
  ipToInt(m[1]); // validate
  if (prefix < 0 || prefix > 32) throw new Error(`prefix out of range: ${cidr}`);
  return { address: m[1], prefix };
}

/**
 * Everything about a subnet, computed.
 *
 * ── /31 and /32, stated rather than fudged ───────────────────────────────────
 * /31 has two addresses and, under classic subnetting arithmetic (2^h − 2), ZERO
 * usable hosts. RFC 3021 later redefined /31 for point-to-point links where both
 * addresses ARE usable. Both are true; which one is correct depends entirely on
 * what is being asked.
 *
 * `usableHosts` returns the classic 0, because that is what the exam's
 * arithmetic teaches and what a "how many usable hosts" question is testing.
 * `rfc3021Usable` carries the other answer, so a lesson discussing
 * point-to-point links has a correct number to cite rather than a contradiction
 * to explain. Collapsing the two into one field is how content ends up
 * confidently wrong in one of the two contexts.
 *
 * /32 is a single host route: 1 address, 0 usable by the same arithmetic.
 */
export function describeSubnet(input: string, maskOrPrefix?: string | number): Subnet {
  let address: string;
  let prefix: number;

  if (maskOrPrefix === undefined) {
    ({ address, prefix } = parseCidr(input));
  } else {
    address = input;
    ipToInt(address);
    prefix =
      typeof maskOrPrefix === "number"
        ? maskOrPrefix
        : /^\d+$/.test(maskOrPrefix)
          ? Number(maskOrPrefix)
          : maskToPrefix(maskOrPrefix);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
      throw new Error(`prefix out of range: /${prefix}`);
    }
  }

  const addrInt = ipToInt(address);
  const maskInt = prefixToMaskInt(prefix);
  const networkInt = (addrInt & maskInt) >>> 0;
  const broadcastInt = (networkInt | (~maskInt >>> 0)) >>> 0;

  const hostBits = 32 - prefix;
  // 2 ** 32 exceeds the 32-bit range but is exactly representable as a double,
  // so /0 reports 4294967296 rather than overflowing to 0.
  const totalAddresses = 2 ** hostBits;
  const usableHosts = hostBits >= 2 ? totalAddresses - 2 : 0;

  return {
    address,
    prefix,
    mask: intToIp(maskInt),
    wildcard: intToIp(~maskInt >>> 0),
    network: intToIp(networkInt),
    broadcast: intToIp(broadcastInt),
    firstHost: hostBits >= 2 ? intToIp((networkInt + 1) >>> 0) : null,
    lastHost: hostBits >= 2 ? intToIp((broadcastInt - 1) >>> 0) : null,
    totalAddresses,
    usableHosts,
  };
}

/** RFC 3021: on a point-to-point /31, both addresses are usable. */
export function rfc3021Usable(prefix: number): number {
  return prefix === 31 ? 2 : describeSubnet("0.0.0.0", prefix).usableHosts;
}

export function isInSubnet(ip: string, cidr: string): boolean {
  const { prefix } = parseCidr(cidr);
  const maskInt = prefixToMaskInt(prefix);
  const { address } = parseCidr(cidr);
  return ((ipToInt(ip) & maskInt) >>> 0) === ((ipToInt(address) & maskInt) >>> 0);
}

export function sameSubnet(a: string, b: string, maskOrPrefix: string | number): boolean {
  const prefix = typeof maskOrPrefix === "number" ? maskOrPrefix : maskToPrefix(maskOrPrefix);
  const maskInt = prefixToMaskInt(prefix);
  return ((ipToInt(a) & maskInt) >>> 0) === ((ipToInt(b) & maskInt) >>> 0);
}

// ─────────────────────────────────────────────────────────────────────────────
// Address classification — objective 1.7 names these explicitly
// ─────────────────────────────────────────────────────────────────────────────

const RANGES = {
  rfc1918: ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"],
  loopback: ["127.0.0.0/8"],
  apipa: ["169.254.0.0/16"],
  multicast: ["224.0.0.0/4"],
  /** RFC 6598, carrier-grade NAT. Routinely mistaken for RFC1918. */
  cgnat: ["100.64.0.0/10"],
  documentation: ["192.0.2.0/24", "198.51.100.0/24", "203.0.113.0/24"],
  linkLocalReserved: ["0.0.0.0/8"],
  broadcast: ["255.255.255.255/32"],
} as const;

function inAny(ip: string, cidrs: readonly string[]): boolean {
  return cidrs.some((c) => isInSubnet(ip, c));
}

export const isRfc1918 = (ip: string): boolean => inAny(ip, RANGES.rfc1918);
export const isLoopback = (ip: string): boolean => inAny(ip, RANGES.loopback);
export const isApipa = (ip: string): boolean => inAny(ip, RANGES.apipa);
export const isMulticast = (ip: string): boolean => inAny(ip, RANGES.multicast);
export const isCgnat = (ip: string): boolean => inAny(ip, RANGES.cgnat);
export const isDocumentation = (ip: string): boolean => inAny(ip, RANGES.documentation);

/** True for anything routable on the public internet. */
export function isPublic(ip: string): boolean {
  return !(
    isRfc1918(ip) ||
    isLoopback(ip) ||
    isApipa(ip) ||
    isMulticast(ip) ||
    isCgnat(ip) ||
    isDocumentation(ip) ||
    inAny(ip, RANGES.linkLocalReserved) ||
    inAny(ip, RANGES.broadcast) ||
    ipToInt(ip) >= ipToInt("240.0.0.0")
  );
}

export type AddressClass = "A" | "B" | "C" | "D" | "E";

/**
 * Classful class by leading bits. Classful addressing was deprecated by CIDR in
 * 1993 and the exam still asks about it, so the function exists — but the
 * `applies_classful_boundary` misconception is one of the most common genuine
 * errors in this objective, and nothing in this module should encourage
 * inferring a MASK from a class. There is deliberately no `classfulMask()`.
 */
export function addressClass(ip: string): AddressClass {
  const first = (ipToInt(ip) >>> 24) & 255;
  if (first < 128) return "A";
  if (first < 192) return "B";
  if (first < 224) return "C";
  if (first < 240) return "D";
  return "E";
}

// ─────────────────────────────────────────────────────────────────────────────
// Verification
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A claim about a subnet, as extracted from generated content. Every field is
 * optional: the verifier checks whatever is asserted and ignores the rest.
 */
export interface Ipv4Claim {
  cidr?: string;
  address?: string;
  mask?: string;
  prefix?: number;
  network?: string;
  broadcast?: string;
  firstHost?: string;
  lastHost?: string;
  usableHosts?: number;
  totalAddresses?: number;
  wildcard?: string;
  isPrivate?: boolean;
  isApipa?: boolean;
  isLoopback?: boolean;
  addressClass?: AddressClass;
}

export interface CheckFailure {
  field: string;
  claimed: string | number | boolean;
  actual: string | number | boolean | null;
}

export interface VerifyResult {
  passed: boolean;
  checks: number;
  failures: CheckFailure[];
}

export function verifyIpv4Claim(claim: Ipv4Claim): VerifyResult {
  const failures: CheckFailure[] = [];
  let checks = 0;

  const spec = claim.cidr ?? claim.address;
  if (!spec) {
    return {
      passed: false,
      checks: 0,
      failures: [{ field: "cidr", claimed: "(absent)", actual: null }],
    };
  }

  let subnet: Subnet;
  try {
    subnet =
      claim.cidr && claim.cidr.includes("/")
        ? describeSubnet(claim.cidr)
        : describeSubnet(spec, claim.mask ?? claim.prefix ?? 24);
  } catch (error) {
    return {
      passed: false,
      checks: 0,
      failures: [{ field: "cidr", claimed: spec, actual: (error as Error).message }],
    };
  }

  const cmp = (field: string, claimed: unknown, actual: string | number | boolean | null): void => {
    if (claimed === undefined || claimed === null) return;
    checks++;
    if (claimed !== actual) {
      failures.push({ field, claimed: claimed as string | number | boolean, actual });
    }
  };

  cmp("mask", claim.mask, subnet.mask);
  cmp("prefix", claim.prefix, subnet.prefix);
  cmp("network", claim.network, subnet.network);
  cmp("broadcast", claim.broadcast, subnet.broadcast);
  cmp("firstHost", claim.firstHost, subnet.firstHost);
  cmp("lastHost", claim.lastHost, subnet.lastHost);
  cmp("usableHosts", claim.usableHosts, subnet.usableHosts);
  cmp("totalAddresses", claim.totalAddresses, subnet.totalAddresses);
  cmp("wildcard", claim.wildcard, subnet.wildcard);
  cmp("isPrivate", claim.isPrivate, isRfc1918(subnet.address));
  cmp("isApipa", claim.isApipa, isApipa(subnet.address));
  cmp("isLoopback", claim.isLoopback, isLoopback(subnet.address));
  cmp("addressClass", claim.addressClass, addressClass(subnet.address));

  return { passed: failures.length === 0, checks, failures };
}

// ─────────────────────────────────────────────────────────────────────────────
// Procedural generation (docs/PRD.md §5.5)
//
// Seeded and deterministic, so a generated question can be reproduced exactly
// from its provenance row. mulberry32 — 32 bits of state, uniform enough for
// picking octets, and eight lines instead of a dependency.
// ─────────────────────────────────────────────────────────────────────────────

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type SubnetQuestionKind =
  | "network-address"
  | "broadcast-address"
  | "usable-hosts"
  | "first-host"
  | "last-host"
  | "mask-for-prefix"
  | "prefix-for-mask"
  | "same-subnet";

export interface GeneratedSubnetQuestion {
  seed: number;
  kind: SubnetQuestionKind;
  stem: string;
  /** The computed answer. Not a model's opinion of the answer. */
  answer: string;
  /** Distractors built from the specific mistakes this question tests for. */
  distractors: string[];
  rationale: string;
  subnet: Subnet;
}

/**
 * One provably-correct subnetting question.
 *
 * The distractors matter as much as the answer. Each is the result of a SPECIFIC
 * error — off-by-one on the host count, network address given for broadcast,
 * classful boundary applied instead of the stated mask — which is what lets a
 * wrong answer be diagnosed rather than merely marked. Random plausible-looking
 * distractors would make the question unmarkable in the tutor sense: knowing
 * that someone picked "the wrong one" teaches nothing.
 */
export function generateSubnetQuestion(
  seed: number,
  kind?: SubnetQuestionKind,
): GeneratedSubnetQuestion {
  const rand = mulberry32(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;

  const kinds: SubnetQuestionKind[] = [
    "network-address",
    "broadcast-address",
    "usable-hosts",
    "first-host",
    "last-host",
    "mask-for-prefix",
    "prefix-for-mask",
    "same-subnet",
  ];
  const chosen = kind ?? pick(kinds);

  // /8–/15 makes for enormous host counts and tedious arithmetic; /30 and
  // narrower are edge cases better asked deliberately than at random.
  const prefix = 16 + Math.floor(rand() * 14); // /16 … /29
  const base = pick(["10", "172", "192", "203"]);
  const octets =
    base === "10"
      ? [10, Math.floor(rand() * 256), Math.floor(rand() * 256), Math.floor(rand() * 256)]
      : base === "172"
        ? [172, 16 + Math.floor(rand() * 16), Math.floor(rand() * 256), Math.floor(rand() * 256)]
        : base === "192"
          ? [192, 168, Math.floor(rand() * 256), Math.floor(rand() * 256)]
          : [203, 0, 113, Math.floor(rand() * 256)];

  const address = octets.join(".");
  const subnet = describeSubnet(address, prefix);

  const classfulPrefix = { A: 8, B: 16, C: 24, D: 24, E: 24 }[addressClass(address)];
  const classfulNetwork = describeSubnet(address, classfulPrefix);

  let stem: string;
  let answer: string;
  let distractors: string[];
  let rationale: string;

  switch (chosen) {
    case "network-address":
      stem = `A host is configured with the address ${address}/${prefix}. What is the network address of the subnet it belongs to?`;
      answer = subnet.network;
      distractors = [
        subnet.broadcast, // confuses_broadcast_with_network_address
        subnet.firstHost ?? address, // off_by_one_boundary
        classfulNetwork.network, // applies_classful_boundary
      ];
      rationale = `AND the address with the mask. /${prefix} is ${subnet.mask}, so ${address} AND ${subnet.mask} = ${subnet.network}. The broadcast address of this subnet is ${subnet.broadcast}, and the classful boundary for this address would give ${classfulNetwork.network} — neither is the answer, because the stated /${prefix} mask is what determines the boundary.`;
      break;

    case "broadcast-address":
      stem = `A host is configured with the address ${address}/${prefix}. What is the broadcast address of its subnet?`;
      answer = subnet.broadcast;
      distractors = [
        subnet.network,
        subnet.lastHost ?? address,
        "255.255.255.255", // confuses_directed_with_limited_broadcast
      ];
      rationale = `Set every host bit to 1. The network is ${subnet.network} and /${prefix} leaves ${32 - prefix} host bits, giving ${subnet.broadcast}. ${subnet.lastHost} is the last USABLE host, one below the broadcast. 255.255.255.255 is the limited broadcast address and is never a subnet's broadcast address.`;
      break;

    case "usable-hosts":
      stem = `How many usable host addresses are available in a /${prefix} subnet?`;
      answer = String(subnet.usableHosts);
      distractors = [
        String(subnet.totalAddresses), // off_by_two: forgot network + broadcast
        String(subnet.totalAddresses - 1), // off_by_one_host_count
        String(2 ** prefix),          // inverts_host_and_network_bits
      ];
      rationale = `/${prefix} leaves ${32 - prefix} host bits, so 2^${32 - prefix} = ${subnet.totalAddresses} total addresses. Subtract two — the network address (${"all host bits 0"}) and the broadcast address (all host bits 1) — for ${subnet.usableHosts} usable. Answering ${subnet.totalAddresses} forgets both; ${subnet.totalAddresses - 1} forgets one.`;
      break;

    case "first-host":
      stem = `What is the first usable host address in the subnet containing ${address}/${prefix}?`;
      answer = subnet.firstHost ?? subnet.network;
      distractors = [subnet.network, subnet.broadcast, subnet.lastHost ?? address];
      rationale = `The network address ${subnet.network} is not assignable to a host. The first usable address is one above it: ${subnet.firstHost}.`;
      break;

    case "last-host":
      stem = `What is the last usable host address in the subnet containing ${address}/${prefix}?`;
      answer = subnet.lastHost ?? subnet.network;
      distractors = [subnet.broadcast, subnet.network, subnet.firstHost ?? address];
      rationale = `The broadcast address ${subnet.broadcast} is not assignable. The last usable address is one below it: ${subnet.lastHost}.`;
      break;

    case "mask-for-prefix":
      stem = `What is the dotted-decimal subnet mask for a /${prefix} network?`;
      answer = subnet.mask;
      distractors = [
        subnet.wildcard, // confuses_wildcard_with_subnet_mask
        prefixToMask(Math.min(32, prefix + 1)),
        prefixToMask(Math.max(0, prefix - 1)),
      ];
      rationale = `/${prefix} means the leftmost ${prefix} bits are network bits, which in dotted decimal is ${subnet.mask}. ${subnet.wildcard} is the WILDCARD mask — the inverse, used in ACLs and OSPF network statements, not in an interface configuration.`;
      break;

    case "prefix-for-mask":
      stem = `A subnet mask of ${subnet.mask} is written in CIDR notation as which prefix length?`;
      answer = `/${prefix}`;
      distractors = [
        `/${Math.min(32, prefix + 1)}`,
        `/${Math.max(0, prefix - 1)}`,
        `/${32 - prefix}`, // inverts_host_and_network_bits
      ];
      rationale = `Count the contiguous 1 bits in ${subnet.mask}: there are ${prefix}, so the prefix is /${prefix}. /${32 - prefix} counts the HOST bits instead, which is the same mask read backwards.`;
      break;

    case "same-subnet": {
      const other = intToIp(
        (ipToInt(subnet.network) + 1 + Math.floor(rand() * Math.max(1, subnet.usableHosts))) >>> 0,
      );
      stem = `Are ${address} and ${other} on the same subnet, given a mask of ${subnet.mask}?`;
      answer = sameSubnet(address, other, prefix) ? "Yes" : "No";
      distractors = [answer === "Yes" ? "No" : "Yes"];
      rationale = `AND both addresses with ${subnet.mask}. ${address} gives ${subnet.network}; ${other} gives ${describeSubnet(other, prefix).network}. Identical results mean the same subnet.`;
      break;
    }
  }

  // A distractor equal to the answer is an unanswerable question. This happens
  // legitimately at small prefixes where firstHost and network converge, so it
  // is filtered rather than asserted against.
  distractors = [...new Set(distractors)].filter((d) => d !== answer);

  return { seed, kind: chosen, stem, answer, distractors, rationale, subnet };
}
