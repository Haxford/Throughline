/**
 * The OSI model — objective 1.1.
 *
 * Same fail-closed stance as ports.ts: a protocol→layer claim about something
 * not in this map FAILS. The map is the verifier's coverage, stated rather than
 * implied.
 *
 * ── One honest complication ──────────────────────────────────────────────────
 * Several protocols genuinely do not sit at one layer, and the exam does not
 * always agree with the RFCs. Rather than pick a side silently, entries carry
 * `layer` (the answer the exam expects) and optional `alsoAt` (where the
 * protocol legitimately also operates). A claim matching either passes.
 *
 * The alternative — asserting a single layer and marking the other wrong —
 * produces content that contradicts a learner's other materials, and "our tutor
 * says one thing and my course says another" is a trust failure we cannot
 * recover from cheaply.
 */

export type OsiLayerNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface OsiLayer {
  number: OsiLayerNumber;
  name: string;
  /** The unit of data at this layer, as the exam names it. */
  pdu: string;
  aliases: string[];
  /** Devices and functions the objective associates with the layer. */
  examples: string[];
}

export const OSI_LAYERS: readonly OsiLayer[] = [
  {
    number: 1,
    name: "Physical",
    pdu: "bit",
    aliases: ["physical", "l1", "layer 1"],
    examples: ["cabling", "connectors", "hubs", "repeaters", "transceivers", "signalling"],
  },
  {
    number: 2,
    name: "Data Link",
    pdu: "frame",
    aliases: ["data link", "datalink", "l2", "layer 2"],
    examples: ["switches", "MAC addressing", "VLANs", "Ethernet", "ARP", "STP", "bridges"],
  },
  {
    number: 3,
    name: "Network",
    pdu: "packet",
    aliases: ["network", "l3", "layer 3"],
    examples: ["routers", "IP addressing", "ICMP", "OSPF", "BGP", "routing"],
  },
  {
    number: 4,
    name: "Transport",
    pdu: "segment (TCP) or datagram (UDP)",
    aliases: ["transport", "l4", "layer 4"],
    examples: ["TCP", "UDP", "port numbers", "segmentation", "flow control"],
  },
  {
    number: 5,
    name: "Session",
    pdu: "data",
    aliases: ["session", "l5", "layer 5"],
    examples: ["session establishment", "session teardown", "NetBIOS", "RPC"],
  },
  {
    number: 6,
    name: "Presentation",
    pdu: "data",
    aliases: ["presentation", "l6", "layer 6"],
    examples: ["encryption", "compression", "character encoding", "TLS (commonly placed here)"],
  },
  {
    number: 7,
    name: "Application",
    pdu: "data",
    aliases: ["application", "l7", "layer 7"],
    examples: ["HTTP", "DNS", "SMTP", "FTP", "SNMP", "DHCP"],
  },
] as const;

interface ProtocolPlacement {
  layer: OsiLayerNumber;
  /** Layers at which the protocol also legitimately operates. */
  alsoAt?: OsiLayerNumber[];
  note?: string;
}

export const PROTOCOL_LAYERS: Readonly<Record<string, ProtocolPlacement>> = {
  // Layer 1
  ethernet_cable: { layer: 1 },
  hub: { layer: 1 },
  repeater: { layer: 1 },
  transceiver: { layer: 1 },
  sfp: { layer: 1 },

  // Layer 2
  ethernet: { layer: 2 },
  mac: { layer: 2 },
  switch: { layer: 2, alsoAt: [3], note: "A multilayer/L3 switch also routes at layer 3." },
  vlan: { layer: 2 },
  stp: { layer: 2 },
  "802.1q": { layer: 2 },
  ppp: { layer: 2 },
  lacp: { layer: 2 },
  arp: {
    layer: 2,
    alsoAt: [3],
    note:
      "ARP resolves a layer 3 address to a layer 2 one and is placed at both, depending on the source. CompTIA generally treats it as layer 2.",
  },

  // Layer 3
  ip: { layer: 3 },
  ipv4: { layer: 3 },
  ipv6: { layer: 3 },
  icmp: { layer: 3 },
  router: { layer: 3 },
  ospf: {
    layer: 3,
    alsoAt: [4],
    note: "OSPF runs directly over IP as protocol 89; some materials place routing protocols at layer 4 or 7.",
  },
  bgp: { layer: 3, alsoAt: [4, 7], note: "BGP is carried over TCP/179." },
  ipsec: { layer: 3 },
  nat: { layer: 3 },

  // Layer 4
  tcp: { layer: 4 },
  udp: { layer: 4 },
  port: { layer: 4 },

  // Layer 5
  netbios: { layer: 5 },
  rpc: { layer: 5 },

  // Layer 6
  tls: {
    layer: 6,
    alsoAt: [5, 4],
    note: "TLS does not map cleanly. CompTIA usually places it at layer 6; it operates between 4 and 7.",
  },
  ssl: { layer: 6, alsoAt: [5, 4] },
  compression: { layer: 6 },

  // Layer 7
  http: { layer: 7 },
  https: { layer: 7 },
  dns: { layer: 7 },
  dhcp: { layer: 7 },
  ftp: { layer: 7 },
  sftp: { layer: 7 },
  smtp: { layer: 7 },
  snmp: { layer: 7 },
  ssh: { layer: 7 },
  telnet: { layer: 7 },
  ldap: { layer: 7 },
  ntp: { layer: 7 },
  syslog: { layer: 7 },
  smb: { layer: 7 },
  rdp: { layer: 7 },
  sip: { layer: 7 },
  tftp: { layer: 7 },
};

const key = (s: string): string => s.trim().toLowerCase().replace(/[\s_-]+/g, "_");

export function layerByNumber(n: number): OsiLayer | undefined {
  return OSI_LAYERS.find((l) => l.number === n);
}

export function layerByName(name: string): OsiLayer | undefined {
  const n = name.trim().toLowerCase();
  return OSI_LAYERS.find((l) => l.name.toLowerCase() === n || l.aliases.includes(n));
}

export interface OsiClaim {
  protocol?: string;
  layer?: number;
  layerName?: string;
  pdu?: string;
}

export interface OsiVerifyResult {
  passed: boolean;
  checks: number;
  failures: { field: string; claimed: string | number; actual: string | number | null; reason: string }[];
}

export function verifyOsiClaim(claim: OsiClaim): OsiVerifyResult {
  const failures: OsiVerifyResult["failures"] = [];
  let checks = 0;

  const claimedLayer =
    claim.layer ?? (claim.layerName ? layerByName(claim.layerName)?.number : undefined);

  if (claim.layerName && !layerByName(claim.layerName)) {
    return {
      passed: false,
      checks: 1,
      failures: [
        {
          field: "layerName",
          claimed: claim.layerName,
          actual: null,
          reason: `"${claim.layerName}" is not one of the seven OSI layers.`,
        },
      ],
    };
  }

  if (claim.protocol !== undefined) {
    checks++;
    const placement = PROTOCOL_LAYERS[key(claim.protocol)];
    if (!placement) {
      // Fail closed, as in ports.ts.
      failures.push({
        field: "protocol",
        claimed: claim.protocol,
        actual: null,
        reason:
          `"${claim.protocol}" is not in the OSI protocol map. Add it deliberately to ` +
          `content/src/verify/osi.ts after checking, or the claim is unverifiable.`,
      });
    } else if (claimedLayer !== undefined) {
      const accepted = [placement.layer, ...(placement.alsoAt ?? [])];
      if (!accepted.includes(claimedLayer as OsiLayerNumber)) {
        failures.push({
          field: "layer",
          claimed: claimedLayer,
          actual: placement.layer,
          reason:
            `${claim.protocol} operates at layer ${placement.layer}` +
            (placement.alsoAt?.length ? ` (also accepted: ${placement.alsoAt.join(", ")})` : "") +
            (placement.note ? ` — ${placement.note}` : "") +
            `, not layer ${claimedLayer}.`,
        });
      }
    }
  }

  if (claim.pdu !== undefined && claimedLayer !== undefined) {
    checks++;
    const layer = layerByNumber(claimedLayer);
    const claimedPdu = claim.pdu.trim().toLowerCase();
    // "segment (TCP) or datagram (UDP)" must accept both words at layer 4.
    const ok = layer ? layer.pdu.toLowerCase().includes(claimedPdu) : false;
    if (!ok) {
      failures.push({
        field: "pdu",
        claimed: claim.pdu,
        actual: layer?.pdu ?? null,
        reason: `The PDU at layer ${claimedLayer} is "${layer?.pdu}".`,
      });
    }
  }

  return { passed: failures.length === 0, checks, failures };
}

/** The canonical order, for ordering-archetype PBQs. */
export function layerOrder(): string[] {
  return OSI_LAYERS.map((l) => l.name);
}
