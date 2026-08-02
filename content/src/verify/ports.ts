/**
 * Ports and protocols — objective 1.4.
 *
 * A fixed table of the protocols the objective actually names, and nothing else.
 *
 * ── Why an unknown port is a FAILURE, not a pass ─────────────────────────────
 * The obvious design is "check claims against the table, ignore what isn't in
 * it". That inverts the guarantee: it means the verifier passes silently on
 * exactly the claims it knows nothing about, which are the claims most likely to
 * be hallucinated. A model inventing "MQTT runs on 1993" would sail through.
 *
 * So: any port or protocol claim outside this table fails, and the fix is to
 * add the entry deliberately after checking it. The verifier's coverage is
 * therefore always visible in this file rather than implied by its silence.
 *
 * ── Reconcile against the ingested document, not against memory ──────────────
 * This table is the VERIFIER's fixed vocabulary. The authority on what objective
 * 1.4 covers is the ingested objectives document in `content/sources/`. When
 * `ingest-objectives` runs against a new exam version, the diff between that
 * document's 1.4 and this table is a thing to read, not to assume.
 */

export type Transport = "tcp" | "udp" | "tcp/udp";

export interface PortEntry {
  ports: number[];
  transport: Transport;
  /** Canonical protocol name as the objective writes it. */
  protocol: string;
  /** Accepted aliases, lowercased. Matching is on these, not on prose. */
  aliases: string[];
  /** What it is for, in one line. */
  purpose: string;
  /** The encrypted alternative the objective pairs it with, if any. Objective
   *  1.4 is explicitly about "…and encrypted alternatives". */
  encryptedAlternative?: string;
  /** True when this IS the encrypted alternative. */
  encrypted: boolean;
}

export const PORT_TABLE: readonly PortEntry[] = [
  {
    ports: [20, 21],
    transport: "tcp",
    protocol: "FTP",
    aliases: ["ftp", "file transfer protocol"],
    purpose: "File transfer. 21 carries control, 20 carries data in active mode.",
    encryptedAlternative: "SFTP (22) or FTPS (990/989)",
    encrypted: false,
  },
  {
    ports: [22],
    transport: "tcp",
    protocol: "SSH",
    aliases: ["ssh", "secure shell", "sftp", "scp", "ssh file transfer protocol"],
    purpose: "Encrypted remote shell. SFTP and SCP are carried over it, on the same port.",
    encrypted: true,
  },
  {
    ports: [23],
    transport: "tcp",
    protocol: "Telnet",
    aliases: ["telnet"],
    purpose: "Remote shell, entirely in cleartext including credentials.",
    encryptedAlternative: "SSH (22)",
    encrypted: false,
  },
  {
    ports: [25],
    transport: "tcp",
    protocol: "SMTP",
    aliases: ["smtp", "simple mail transfer protocol"],
    purpose: "Mail transfer between servers.",
    encryptedAlternative: "SMTPS (587 with STARTTLS, or 465 implicit TLS)",
    encrypted: false,
  },
  {
    ports: [53],
    transport: "tcp/udp",
    protocol: "DNS",
    aliases: ["dns", "domain name system"],
    purpose:
      "Name resolution. UDP for ordinary queries; TCP for zone transfers and responses over 512 bytes.",
    encryptedAlternative: "DoT (853) or DoH (443)",
    encrypted: false,
  },
  {
    ports: [67, 68],
    transport: "udp",
    protocol: "DHCP",
    aliases: ["dhcp", "dynamic host configuration protocol"],
    purpose: "Address assignment. 67 is the server, 68 is the client.",
    encrypted: false,
  },
  {
    ports: [69],
    transport: "udp",
    protocol: "TFTP",
    aliases: ["tftp", "trivial file transfer protocol"],
    purpose: "Minimal file transfer, no authentication. Config and image transfers on network kit.",
    encryptedAlternative: "SFTP (22)",
    encrypted: false,
  },
  {
    ports: [80],
    transport: "tcp",
    protocol: "HTTP",
    aliases: ["http", "hypertext transfer protocol"],
    purpose: "Web traffic in cleartext.",
    encryptedAlternative: "HTTPS (443)",
    encrypted: false,
  },
  {
    ports: [123],
    transport: "udp",
    protocol: "NTP",
    aliases: ["ntp", "network time protocol"],
    purpose: "Clock synchronisation.",
    encrypted: false,
  },
  {
    ports: [161, 162],
    transport: "udp",
    protocol: "SNMP",
    aliases: ["snmp", "simple network management protocol"],
    purpose: "Device monitoring. 161 for queries, 162 for traps sent to the manager.",
    encryptedAlternative: "SNMPv3, which adds authentication and encryption on the same ports",
    encrypted: false,
  },
  {
    ports: [389],
    transport: "tcp/udp",
    protocol: "LDAP",
    aliases: ["ldap", "lightweight directory access protocol"],
    purpose: "Directory lookups.",
    encryptedAlternative: "LDAPS (636)",
    encrypted: false,
  },
  {
    ports: [443],
    transport: "tcp",
    protocol: "HTTPS",
    aliases: ["https", "http over tls", "http over ssl"],
    purpose: "Web traffic over TLS.",
    encrypted: true,
  },
  {
    ports: [445],
    transport: "tcp",
    protocol: "SMB",
    aliases: ["smb", "server message block", "cifs"],
    purpose: "Windows file and printer sharing.",
    encrypted: false,
  },
  {
    ports: [514],
    transport: "udp",
    protocol: "Syslog",
    aliases: ["syslog"],
    purpose: "Log shipping to a collector.",
    encryptedAlternative: "Syslog over TLS (6514)",
    encrypted: false,
  },
  {
    ports: [587],
    transport: "tcp",
    protocol: "SMTP submission",
    aliases: ["smtp submission", "smtps", "smtp tls", "mail submission"],
    purpose: "Mail submission from a client, with STARTTLS.",
    encrypted: true,
  },
  {
    ports: [636],
    transport: "tcp",
    protocol: "LDAPS",
    aliases: ["ldaps", "ldap over ssl", "ldap over tls", "secure ldap"],
    purpose: "Directory lookups over TLS.",
    encrypted: true,
  },
  {
    ports: [1433],
    transport: "tcp",
    protocol: "Microsoft SQL Server",
    aliases: ["ms sql", "mssql", "sql server", "microsoft sql server"],
    purpose: "Database connections to SQL Server.",
    encrypted: false,
  },
  {
    ports: [3389],
    transport: "tcp",
    protocol: "RDP",
    aliases: ["rdp", "remote desktop protocol", "remote desktop"],
    purpose: "Remote graphical desktop to a Windows host.",
    encrypted: true,
  },
  {
    ports: [5060, 5061],
    transport: "tcp/udp",
    protocol: "SIP",
    aliases: ["sip", "session initiation protocol"],
    purpose: "VoIP call setup and teardown. 5060 cleartext, 5061 over TLS.",
    encryptedAlternative: "SIP over TLS (5061)",
    encrypted: false,
  },
] as const;

// ─────────────────────────────────────────────────────────────────────────────

const norm = (s: string): string => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function findByPort(port: number): PortEntry | undefined {
  return PORT_TABLE.find((e) => e.ports.includes(port));
}

export function findByProtocol(name: string): PortEntry | undefined {
  const n = norm(name);
  return PORT_TABLE.find((e) => norm(e.protocol) === n || e.aliases.some((a) => norm(a) === n));
}

/** Every port the table knows. Useful for asserting question coverage. */
export function knownPorts(): number[] {
  return [...new Set(PORT_TABLE.flatMap((e) => e.ports))].sort((a, b) => a - b);
}

export interface PortClaim {
  protocol: string;
  port?: number;
  ports?: number[];
  transport?: Transport;
  encrypted?: boolean;
}

export interface PortCheckFailure {
  field: string;
  claimed: string | number | boolean;
  actual: string | number | boolean | null;
  reason: string;
}

export interface PortVerifyResult {
  passed: boolean;
  checks: number;
  failures: PortCheckFailure[];
}

export function verifyPortClaim(claim: PortClaim): PortVerifyResult {
  const failures: PortCheckFailure[] = [];
  let checks = 0;

  const entry = findByProtocol(claim.protocol);
  if (!entry) {
    // Fail closed. See the header: the protocols this verifier does not know
    // are precisely the ones a model is most free to invent facts about.
    return {
      passed: false,
      checks: 1,
      failures: [
        {
          field: "protocol",
          claimed: claim.protocol,
          actual: null,
          reason:
            `"${claim.protocol}" is not in the objective 1.4 port table. Either the claim is ` +
            `invented, or the table needs a deliberate addition — check the ingested objectives ` +
            `document, then add it to content/src/verify/ports.ts.`,
        },
      ],
    };
  }

  const claimed = claim.ports ?? (claim.port === undefined ? undefined : [claim.port]);
  if (claimed !== undefined) {
    checks++;
    const wrong = claimed.filter((p) => !entry.ports.includes(p));
    if (wrong.length > 0) {
      failures.push({
        field: "port",
        claimed: wrong.join(", "),
        actual: entry.ports.join(", "),
        reason: `${entry.protocol} uses ${entry.ports.join("/")}, not ${wrong.join("/")}.`,
      });
    }
  }

  if (claim.transport !== undefined) {
    checks++;
    if (claim.transport !== entry.transport) {
      failures.push({
        field: "transport",
        claimed: claim.transport,
        actual: entry.transport,
        reason: `${entry.protocol} runs over ${entry.transport.toUpperCase()}.`,
      });
    }
  }

  if (claim.encrypted !== undefined) {
    checks++;
    if (claim.encrypted !== entry.encrypted) {
      failures.push({
        field: "encrypted",
        claimed: claim.encrypted,
        actual: entry.encrypted,
        reason: entry.encrypted
          ? `${entry.protocol} IS the encrypted option.`
          : `${entry.protocol} is cleartext; the encrypted alternative is ${entry.encryptedAlternative ?? "not listed"}.`,
      });
    }
  }

  return { passed: failures.length === 0, checks, failures };
}

/**
 * A port number introduced by a keyword: "port 443", "ports 20", "TCP 22",
 * "UDP/53". The keyword is required. A bare number in prose ("512 bytes",
 * "layer 4", "N10-009") is not a port claim, and treating it as one is how a
 * scanner starts producing failures nobody believes.
 */
const PORT_TOKEN = String.raw`(?:\bports?\s+|\b(?:tcp|udp)[\s/]+)(\d{1,5})`;

/**
 * The gap allowed between a protocol name and its port.
 *
 * Note what is EXCLUDED: `.` `,` `;` `:` and newline. The window must not cross
 * a clause boundary. "HTTPS uses port 443, while HTTP uses port 80" is two
 * independent claims, and a window that spans the comma reads it as one claim
 * pairing HTTP with 443 — a false failure on prose that is entirely correct.
 * That is not hypothetical; it is what the first version of this function did.
 */
const GAP = String.raw`[^.,;:\n]{0,40}?`;

/**
 * Scan free prose for "PROTOCOL … port N" style assertions and check each.
 *
 * Deliberately conservative. It matches an explicit port number within a short
 * window of a known protocol name and nothing cleverer, because a loose matcher
 * produces false failures, and a verifier that cries wolf gets switched off —
 * at which point it protects nothing. Prose claims it cannot parse are reported
 * as `unparsed` rather than silently passed, so the gap is visible.
 *
 * This is the SECOND, weaker pass. The structured `claims` a generator declares
 * are the primary gate (see ./index.ts); this exists only to catch a claim the
 * model made in prose but forgot to declare.
 */
export function scanProseForPortClaims(text: string): {
  results: { protocol: string; port: number; passed: boolean; reason?: string }[];
  unparsedPortMentions: number[];
} {
  const results: { protocol: string; port: number; passed: boolean; reason?: string }[] = [];
  const claimedPorts = new Set<number>();

  for (const entry of PORT_TABLE) {
    const names = [entry.protocol, ...entry.aliases]
      .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|");

    // Forward — "SSH uses port 22", "SSH (port 22)", "SSH on TCP 22".
    // The LEADING \b is load-bearing: without it "FTP" matches inside "SFTP"
    // and reports FTP-on-22, which is both wrong and confusing, since SFTP on
    // 22 is correct.
    const forward = new RegExp(String.raw`\b(?:${names})\b${GAP}${PORT_TOKEN}`, "gi");
    // Reverse — "port 22 (SSH)", "port 443 for HTTPS".
    const reverse = new RegExp(String.raw`${PORT_TOKEN}${GAP}\b(?:${names})\b`, "gi");

    // Each direction gets its own pass over the full text. Sharing one regex
    // via alternation shares `lastIndex` too, so a reverse match would consume
    // the protocol name that a later forward match needed, silently dropping a
    // real claim.
    const seen = new Set<number>();
    for (const re of [forward, reverse]) {
      for (const m of text.matchAll(re)) {
        const port = Number(m[1]);
        if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
        claimedPorts.add(port);
        if (seen.has(port)) continue; // same claim found from both directions
        seen.add(port);
        const verdict = verifyPortClaim({ protocol: entry.protocol, port });
        results.push({
          protocol: entry.protocol,
          port,
          passed: verdict.passed,
          ...(verdict.failures[0]?.reason ? { reason: verdict.failures[0].reason } : {}),
        });
      }
    }
  }

  const allPortMentions = [...text.matchAll(new RegExp(PORT_TOKEN, "gi"))]
    .map((m) => Number(m[1]))
    .filter((p) => Number.isInteger(p) && p > 0 && p <= 65535);

  return {
    results,
    unparsedPortMentions: [...new Set(allPortMentions.filter((p) => !claimedPorts.has(p)))],
  };
}
