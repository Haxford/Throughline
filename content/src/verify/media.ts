/**
 * Cabling, transceivers and distance limits — objective 1.5.
 *
 * Distance and bandwidth figures are the single most hallucinated category in
 * this domain, because they are plausible-looking numbers with no internal
 * structure a model can reason its way back to. "Cat6 supports 10GBASE-T to
 * 100 m" is wrong, reads perfectly, and is the sort of thing a reviewer skims
 * past at item 800 of 1,200.
 *
 * Same fail-closed stance as ports.ts and osi.ts: a standard not in this table
 * cannot be verified, so a claim about it fails.
 *
 * ── On tolerance ─────────────────────────────────────────────────────────────
 * Distances are compared EXACTLY against the figure the objective teaches, not
 * within a tolerance. Multimode fibre reach genuinely varies with the fibre
 * grade, which is why the OM-grade variants are separate rows rather than a
 * range on one row. A tolerance would let 90 m pass for 100 m, and 90 m is a
 * different (wrong) answer, not a rounding of the right one.
 */

export type CableCategory =
  | "cat5"
  | "cat5e"
  | "cat6"
  | "cat6a"
  | "cat7"
  | "cat8"
  | "mmf"
  | "smf"
  | "coax";

export interface MediaStandard {
  /** The standard as the objective names it. */
  name: string;
  aliases: string[];
  category: CableCategory;
  /** Nominal bandwidth in Mbps. */
  speedMbps: number;
  /** Maximum supported distance in metres at that speed. */
  maxDistanceM: number;
  note?: string;
}

export const MEDIA_STANDARDS: readonly MediaStandard[] = [
  // ── Copper, twisted pair ───────────────────────────────────────────────────
  {
    name: "100BASE-TX",
    aliases: ["100base-tx", "fast ethernet", "100basetx"],
    category: "cat5",
    speedMbps: 100,
    maxDistanceM: 100,
  },
  {
    name: "1000BASE-T",
    aliases: ["1000base-t", "gigabit ethernet", "1000baset", "gigabit over copper"],
    category: "cat5e",
    speedMbps: 1000,
    maxDistanceM: 100,
    note: "Cat5e is the usual minimum; Cat5 will often carry it but is not rated for it.",
  },
  {
    name: "10GBASE-T (Cat6)",
    aliases: ["10gbase-t cat6", "10gbase-t over cat6"],
    category: "cat6",
    speedMbps: 10_000,
    maxDistanceM: 55,
    note:
      "THE distance fact most often got wrong: Cat6 carries 10GBASE-T to 55 m, not 100 m. " +
      "100 m requires Cat6a.",
  },
  {
    name: "10GBASE-T (Cat6a)",
    aliases: ["10gbase-t cat6a", "10gbase-t over cat6a", "10gbase-t"],
    category: "cat6a",
    speedMbps: 10_000,
    maxDistanceM: 100,
  },
  {
    name: "Cat7",
    aliases: ["cat7", "category 7"],
    category: "cat7",
    speedMbps: 10_000,
    maxDistanceM: 100,
    note: "Shielded, GG45/TERA connectors. Not a TIA/EIA-recognised category in North America.",
  },
  {
    name: "Cat8",
    aliases: ["cat8", "category 8"],
    category: "cat8",
    speedMbps: 40_000,
    maxDistanceM: 30,
    note: "Data-centre top-of-rack runs only. The short reach is the point of the category.",
  },

  // ── Fibre ──────────────────────────────────────────────────────────────────
  {
    name: "1000BASE-SX",
    aliases: ["1000base-sx", "1000basesx"],
    category: "mmf",
    speedMbps: 1000,
    maxDistanceM: 550,
    note: "Multimode, 850 nm. Reach depends on OM grade; 550 m is the OM2 figure.",
  },
  {
    name: "1000BASE-LX",
    aliases: ["1000base-lx", "1000baselx"],
    category: "smf",
    speedMbps: 1000,
    maxDistanceM: 5000,
    note: "Single-mode, 1310 nm.",
  },
  {
    name: "10GBASE-SR",
    aliases: ["10gbase-sr", "10gbasesr"],
    category: "mmf",
    speedMbps: 10_000,
    maxDistanceM: 400,
    note: "Multimode. 400 m on OM4; 300 m on OM3; 33 m on OM1.",
  },
  {
    name: "10GBASE-LR",
    aliases: ["10gbase-lr", "10gbaselr"],
    category: "smf",
    speedMbps: 10_000,
    maxDistanceM: 10_000,
    note: "Single-mode, 1310 nm.",
  },
  {
    name: "10GBASE-ER",
    aliases: ["10gbase-er", "10gbaseer"],
    category: "smf",
    speedMbps: 10_000,
    maxDistanceM: 40_000,
  },
] as const;

export type TransceiverForm = "SFP" | "SFP+" | "QSFP" | "QSFP+" | "QSFP28" | "GBIC";

export interface Transceiver {
  form: TransceiverForm;
  aliases: string[];
  maxSpeedMbps: number;
  note?: string;
}

export const TRANSCEIVERS: readonly Transceiver[] = [
  { form: "GBIC", aliases: ["gbic"], maxSpeedMbps: 1000, note: "Superseded by SFP." },
  { form: "SFP", aliases: ["sfp", "mini-gbic", "mini gbic"], maxSpeedMbps: 1000 },
  { form: "SFP+", aliases: ["sfp+", "sfp plus"], maxSpeedMbps: 10_000 },
  { form: "QSFP", aliases: ["qsfp"], maxSpeedMbps: 4000, note: "4 × 1 Gbps lanes." },
  { form: "QSFP+", aliases: ["qsfp+", "qsfp plus"], maxSpeedMbps: 40_000, note: "4 × 10 Gbps lanes." },
  { form: "QSFP28", aliases: ["qsfp28"], maxSpeedMbps: 100_000, note: "4 × 25 Gbps lanes." },
] as const;

const norm = (s: string): string => s.trim().toLowerCase().replace(/[\s_]+/g, " ");

export function findStandard(name: string): MediaStandard | undefined {
  const n = norm(name);
  return MEDIA_STANDARDS.find((s) => norm(s.name) === n || s.aliases.some((a) => norm(a) === n));
}

export function findTransceiver(form: string): Transceiver | undefined {
  const n = norm(form);
  return TRANSCEIVERS.find((t) => norm(t.form) === n || t.aliases.some((a) => norm(a) === n));
}

export interface MediaClaim {
  standard?: string;
  transceiver?: string;
  speedMbps?: number;
  maxDistanceM?: number;
  category?: CableCategory;
}

export interface MediaVerifyResult {
  passed: boolean;
  checks: number;
  failures: { field: string; claimed: string | number; actual: string | number | null; reason: string }[];
}

export function verifyMediaClaim(claim: MediaClaim): MediaVerifyResult {
  const failures: MediaVerifyResult["failures"] = [];
  let checks = 0;

  if (claim.standard !== undefined) {
    const std = findStandard(claim.standard);
    if (!std) {
      return {
        passed: false,
        checks: 1,
        failures: [
          {
            field: "standard",
            claimed: claim.standard,
            actual: null,
            reason:
              `"${claim.standard}" is not in the objective 1.5 media table. Add it deliberately ` +
              `to content/src/verify/media.ts after checking, or the claim is unverifiable.`,
          },
        ],
      };
    }

    if (claim.speedMbps !== undefined) {
      checks++;
      if (claim.speedMbps !== std.speedMbps) {
        failures.push({
          field: "speedMbps",
          claimed: claim.speedMbps,
          actual: std.speedMbps,
          reason: `${std.name} runs at ${std.speedMbps} Mbps.`,
        });
      }
    }

    if (claim.maxDistanceM !== undefined) {
      checks++;
      if (claim.maxDistanceM !== std.maxDistanceM) {
        failures.push({
          field: "maxDistanceM",
          claimed: claim.maxDistanceM,
          actual: std.maxDistanceM,
          reason:
            `${std.name} reaches ${std.maxDistanceM} m` + (std.note ? ` — ${std.note}` : "") + ".",
        });
      }
    }

    if (claim.category !== undefined) {
      checks++;
      if (claim.category !== std.category) {
        failures.push({
          field: "category",
          claimed: claim.category,
          actual: std.category,
          reason: `${std.name} is specified over ${std.category}.`,
        });
      }
    }
  }

  if (claim.transceiver !== undefined) {
    const t = findTransceiver(claim.transceiver);
    if (!t) {
      failures.push({
        field: "transceiver",
        claimed: claim.transceiver,
        actual: null,
        reason: `"${claim.transceiver}" is not in the objective 1.5 transceiver table.`,
      });
    } else if (claim.speedMbps !== undefined && claim.standard === undefined) {
      checks++;
      if (claim.speedMbps > t.maxSpeedMbps) {
        failures.push({
          field: "speedMbps",
          claimed: claim.speedMbps,
          actual: t.maxSpeedMbps,
          reason: `${t.form} tops out at ${t.maxSpeedMbps} Mbps${t.note ? ` — ${t.note}` : ""}.`,
        });
      }
    }
  }

  return { passed: failures.length === 0, checks, failures };
}
