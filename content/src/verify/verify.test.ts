/**
 * Verifier suite. 100% pass is required before ANY promotion (docs/PRD.md §9,
 * Stage 3 gate).
 *
 * The important half of this file is the "deliberately wrong" block. A verifier
 * that has only ever been shown correct input is a verifier nobody has tested —
 * it is trivial to write one that returns `passed: true` unconditionally and
 * passes every happy-path assertion. The three cases §7 of the plan names —
 * SSH on 23, TCP at layer 2, a /26 with 64 usable hosts — are each asserted to
 * FAIL, and so is fail-closed behaviour on unknown input.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  addressClass,
  describeSubnet,
  generateSubnetQuestion,
  intToIp,
  ipToInt,
  isApipa,
  isLoopback,
  isRfc1918,
  maskToPrefix,
  prefixToMask,
  prefixToWildcard,
  rfc3021Usable,
  sameSubnet,
  verifyIpv4Claim,
} from "./ipv4.js";
import { findByPort, findByProtocol, verifyPortClaim, scanProseForPortClaims } from "./ports.js";
import { verifyOsiClaim, layerByNumber } from "./osi.js";
import { verifyMediaClaim } from "./media.js";
import { verifyArtefact } from "./index.js";

// ═════════════════════════════════════════════════════════════════════════════
// IPv4 — conversions and 32-bit hygiene
// ═════════════════════════════════════════════════════════════════════════════

describe("ipv4 conversions", () => {
  it("round-trips addresses across the signed-32-bit boundary", () => {
    // Everything from 128.0.0.0 up is where a missing `>>> 0` goes negative.
    for (const ip of ["0.0.0.0", "10.0.0.1", "127.255.255.255", "128.0.0.0", "192.168.1.1", "255.255.255.255"]) {
      assert.equal(intToIp(ipToInt(ip)), ip, ip);
    }
  });

  it("rejects malformed octets that Number() would tolerate", () => {
    for (const bad of ["1.2.3", "1.2.3.4.5", "256.0.0.1", "1.2.3.01", "1.2.3.+4", "1.2.3.1e2", "a.b.c.d"]) {
      assert.throws(() => ipToInt(bad), new RegExp("."), `should reject ${bad}`);
    }
  });

  it("converts prefix to mask at both ends of the range", () => {
    assert.equal(prefixToMask(0), "0.0.0.0");
    assert.equal(prefixToMask(8), "255.0.0.0");
    assert.equal(prefixToMask(24), "255.255.255.0");
    assert.equal(prefixToMask(26), "255.255.255.192");
    assert.equal(prefixToMask(32), "255.255.255.255");
  });

  it("converts mask to prefix and rejects discontiguous masks", () => {
    assert.equal(maskToPrefix("255.255.255.192"), 26);
    assert.equal(maskToPrefix("255.255.240.0"), 20);
    assert.equal(maskToPrefix("0.0.0.0"), 0);
    assert.equal(maskToPrefix("255.255.255.255"), 32);
    // Bit-counting alone would call this /16 and be confidently wrong.
    assert.throws(() => maskToPrefix("255.0.255.0"), /contiguous/);
    assert.throws(() => maskToPrefix("255.255.255.1"), /contiguous/);
  });

  it("computes wildcard masks", () => {
    assert.equal(prefixToWildcard(24), "0.0.0.255");
    assert.equal(prefixToWildcard(26), "0.0.0.63");
  });
});

describe("subnet arithmetic", () => {
  it("describes a /26 correctly", () => {
    const s = describeSubnet("192.168.1.100/26");
    assert.equal(s.network, "192.168.1.64");
    assert.equal(s.broadcast, "192.168.1.127");
    assert.equal(s.firstHost, "192.168.1.65");
    assert.equal(s.lastHost, "192.168.1.126");
    assert.equal(s.totalAddresses, 64);
    assert.equal(s.usableHosts, 62); // NOT 64, and NOT 63
    assert.equal(s.mask, "255.255.255.192");
  });

  it("describes a /30 point-to-point link", () => {
    const s = describeSubnet("10.0.0.5", 30);
    assert.equal(s.network, "10.0.0.4");
    assert.equal(s.broadcast, "10.0.0.7");
    assert.equal(s.firstHost, "10.0.0.5");
    assert.equal(s.lastHost, "10.0.0.6");
    assert.equal(s.usableHosts, 2);
  });

  it("handles /31 and /32 without pretending they are ordinary", () => {
    const s31 = describeSubnet("10.0.0.0/31");
    assert.equal(s31.totalAddresses, 2);
    assert.equal(s31.usableHosts, 0, "classic arithmetic gives 0");
    assert.equal(s31.firstHost, null);
    assert.equal(rfc3021Usable(31), 2, "RFC 3021 gives 2, and both answers are recorded");

    const s32 = describeSubnet("10.0.0.1/32");
    assert.equal(s32.totalAddresses, 1);
    assert.equal(s32.usableHosts, 0);
    assert.equal(s32.network, "10.0.0.1");
    assert.equal(s32.broadcast, "10.0.0.1");
  });

  it("does not overflow at /0", () => {
    const s = describeSubnet("0.0.0.0/0");
    assert.equal(s.totalAddresses, 4294967296);
    assert.equal(s.broadcast, "255.255.255.255");
  });

  it("computes a /12 boundary, where octet-counting by hand usually fails", () => {
    const s = describeSubnet("172.20.30.40/12");
    assert.equal(s.network, "172.16.0.0");
    assert.equal(s.broadcast, "172.31.255.255");
    assert.equal(s.usableHosts, 1048574);
  });

  it("decides same-subnet membership", () => {
    assert.equal(sameSubnet("192.168.1.65", "192.168.1.126", 26), true);
    assert.equal(sameSubnet("192.168.1.65", "192.168.1.130", 26), false);
  });
});

describe("address classification", () => {
  it("identifies RFC1918, APIPA and loopback", () => {
    assert.equal(isRfc1918("10.1.2.3"), true);
    assert.equal(isRfc1918("172.16.0.1"), true);
    assert.equal(isRfc1918("172.32.0.1"), false, "172.32 is outside the /12");
    assert.equal(isRfc1918("192.168.0.1"), true);
    assert.equal(isRfc1918("8.8.8.8"), false);
    assert.equal(isApipa("169.254.10.1"), true);
    assert.equal(isApipa("169.253.10.1"), false);
    assert.equal(isLoopback("127.0.0.1"), true);
    assert.equal(isLoopback("127.255.255.254"), true);
  });

  it("assigns classful classes", () => {
    assert.equal(addressClass("10.0.0.1"), "A");
    assert.equal(addressClass("172.16.0.1"), "B");
    assert.equal(addressClass("192.168.0.1"), "C");
    assert.equal(addressClass("224.0.0.1"), "D");
    assert.equal(addressClass("240.0.0.1"), "E");
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Deliberately wrong facts — the cases §7 of the plan names.
// Each of these MUST fail. A green suite here with a broken verifier is the
// failure mode this block exists to prevent.
// ═════════════════════════════════════════════════════════════════════════════

describe("deliberately wrong facts are caught", () => {
  it("catches a /26 claimed to have 64 usable hosts", () => {
    const r = verifyIpv4Claim({ cidr: "192.168.1.0/26", usableHosts: 64 });
    assert.equal(r.passed, false);
    assert.equal(r.failures[0]?.field, "usableHosts");
    assert.equal(r.failures[0]?.actual, 62);
  });

  it("catches the off-by-one 63 as well as the off-by-two 64", () => {
    assert.equal(verifyIpv4Claim({ cidr: "192.168.1.0/26", usableHosts: 63 }).passed, false);
    assert.equal(verifyIpv4Claim({ cidr: "192.168.1.0/26", usableHosts: 62 }).passed, true);
  });

  it("catches a broadcast address given as the network address", () => {
    const r = verifyIpv4Claim({ cidr: "192.168.1.100/26", broadcast: "192.168.1.64" });
    assert.equal(r.passed, false);
    assert.equal(r.failures[0]?.actual, "192.168.1.127");
  });

  it("catches a classful boundary applied instead of the stated mask", () => {
    const r = verifyIpv4Claim({ cidr: "10.20.30.40/24", network: "10.0.0.0" });
    assert.equal(r.passed, false);
    assert.equal(r.failures[0]?.actual, "10.20.30.0");
  });

  it("catches SSH claimed on port 23", () => {
    const r = verifyPortClaim({ protocol: "SSH", port: 23 });
    assert.equal(r.passed, false);
    assert.equal(r.failures[0]?.field, "port");
    assert.match(r.failures[0]?.reason ?? "", /SSH uses 22/);
  });

  it("catches Telnet claimed as encrypted", () => {
    const r = verifyPortClaim({ protocol: "Telnet", port: 23, encrypted: true });
    assert.equal(r.passed, false);
    assert.match(r.failures[0]?.reason ?? "", /cleartext/);
  });

  it("catches DHCP claimed over TCP", () => {
    const r = verifyPortClaim({ protocol: "DHCP", transport: "tcp" });
    assert.equal(r.passed, false);
    assert.equal(r.failures[0]?.actual, "udp");
  });

  it("catches TCP claimed at layer 2", () => {
    const r = verifyOsiClaim({ protocol: "TCP", layer: 2 });
    assert.equal(r.passed, false);
    assert.equal(r.failures[0]?.actual, 4);
    assert.match(r.failures[0]?.reason ?? "", /layer 4/);
  });

  it("catches a router claimed at layer 2", () => {
    assert.equal(verifyOsiClaim({ protocol: "router", layer: 2 }).passed, false);
  });

  it("catches the wrong PDU for a layer", () => {
    const r = verifyOsiClaim({ layer: 3, pdu: "frame" });
    assert.equal(r.passed, false);
    assert.equal(r.failures[0]?.actual, "packet");
  });

  it("catches 10GBASE-T over Cat6 claimed at 100 m", () => {
    // The single most common distance error in objective 1.5.
    const r = verifyMediaClaim({ standard: "10GBASE-T (Cat6)", maxDistanceM: 100 });
    assert.equal(r.passed, false);
    assert.equal(r.failures[0]?.actual, 55);
  });

  it("catches an SFP claimed to carry 10 Gbps", () => {
    const r = verifyMediaClaim({ transceiver: "SFP", speedMbps: 10_000 });
    assert.equal(r.passed, false);
    assert.equal(r.failures[0]?.actual, 1000);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Fail-closed on unknown input — the property that stops the verifiers being
// silently useless on exactly the claims most likely to be invented.
// ═════════════════════════════════════════════════════════════════════════════

describe("unknown claims fail rather than pass", () => {
  it("fails an invented protocol", () => {
    const r = verifyPortClaim({ protocol: "MQTT", port: 1883 });
    assert.equal(r.passed, false, "a protocol outside the table must not pass silently");
    assert.match(r.failures[0]?.reason ?? "", /not in the objective 1\.4 port table/);
  });

  it("fails an invented protocol in the OSI map", () => {
    const r = verifyOsiClaim({ protocol: "QUIC", layer: 4 });
    assert.equal(r.passed, false);
  });

  it("fails an invented media standard", () => {
    const r = verifyMediaClaim({ standard: "40GBASE-QQ", maxDistanceM: 100 });
    assert.equal(r.passed, false);
  });

  it("fails an invented OSI layer name", () => {
    assert.equal(verifyOsiClaim({ layerName: "Transmission" }).passed, false);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Correct facts pass — so the suite is not vacuously green.
// ═════════════════════════════════════════════════════════════════════════════

describe("correct facts pass", () => {
  it("accepts the objective 1.4 table", () => {
    for (const [protocol, port] of [
      ["FTP", 21], ["SSH", 22], ["Telnet", 23], ["SMTP", 25], ["DNS", 53],
      ["DHCP", 67], ["TFTP", 69], ["HTTP", 80], ["NTP", 123], ["SNMP", 161],
      ["LDAP", 389], ["HTTPS", 443], ["SMB", 445], ["Syslog", 514],
      ["LDAPS", 636], ["RDP", 3389], ["SIP", 5060],
    ] as const) {
      assert.equal(verifyPortClaim({ protocol, port }).passed, true, `${protocol}:${port}`);
    }
  });

  it("resolves protocols by alias and ports in reverse", () => {
    assert.equal(findByProtocol("secure shell")?.protocol, "SSH");
    assert.equal(findByProtocol("sftp")?.protocol, "SSH", "SFTP rides on SSH's port");
    assert.equal(findByPort(3389)?.protocol, "RDP");
  });

  it("accepts protocols that legitimately sit at more than one layer", () => {
    // ARP is placed at 2 by CompTIA and at 3 by other materials. Both pass;
    // asserting one and failing the other would contradict a learner's course.
    assert.equal(verifyOsiClaim({ protocol: "ARP", layer: 2 }).passed, true);
    assert.equal(verifyOsiClaim({ protocol: "ARP", layer: 3 }).passed, true);
    assert.equal(verifyOsiClaim({ protocol: "ARP", layer: 7 }).passed, false);
  });

  it("accepts either PDU name at layer 4", () => {
    assert.equal(verifyOsiClaim({ layer: 4, pdu: "segment" }).passed, true);
    assert.equal(verifyOsiClaim({ layer: 4, pdu: "datagram" }).passed, true);
    assert.equal(layerByNumber(2)?.pdu, "frame");
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Prose scanning
// ═════════════════════════════════════════════════════════════════════════════

describe("prose scanning", () => {
  it("catches a wrong port asserted in prose", () => {
    const scan = scanProseForPortClaims("Administrators connect with SSH on port 23 for security.");
    assert.ok(scan.results.some((r) => r.protocol === "SSH" && !r.passed));
  });

  it("passes correct prose", () => {
    const scan = scanProseForPortClaims("HTTPS uses port 443, while HTTP uses port 80.");
    assert.ok(scan.results.length >= 2);
    assert.ok(scan.results.every((r) => r.passed));
  });

  it("reports port mentions it could not attribute rather than passing them", () => {
    const scan = scanProseForPortClaims("The appliance listens on port 8443 for management.");
    assert.deepEqual(scan.unparsedPortMentions, [8443]);
  });

  // ── Regressions ────────────────────────────────────────────────────────────
  // Both of these were real bugs. The first version of the scanner failed the
  // "passes correct prose" case above for two compounding reasons, and a
  // false failure on correct prose is the worst outcome this module can
  // produce: it trains a reviewer to disbelieve the verifier.

  it("does not pair a port with a protocol across a clause boundary", () => {
    // "port 443, while HTTP" — the reverse-order branch used to span the comma
    // and report HTTP-on-443. Every claim here is correct; nothing may fail.
    const scan = scanProseForPortClaims("HTTPS uses port 443, while HTTP uses port 80.");
    assert.ok(scan.results.every((r) => r.passed), JSON.stringify(scan.results));
    assert.ok(scan.results.some((r) => r.protocol === "HTTPS" && r.port === 443));
    assert.ok(scan.results.some((r) => r.protocol === "HTTP" && r.port === 80));
    assert.deepEqual(scan.unparsedPortMentions, []);
  });

  it("does not let one match consume the text a later match needs", () => {
    // Forward and reverse used to share a regex, and therefore a `lastIndex`.
    // A reverse match ate the protocol name a forward match needed, so port 80
    // silently vanished from `results` and surfaced as "unparsed".
    const scan = scanProseForPortClaims("Use port 22 (SSH), not port 23 (Telnet).");
    assert.ok(scan.results.some((r) => r.protocol === "SSH" && r.port === 22 && r.passed));
    assert.ok(scan.results.some((r) => r.protocol === "Telnet" && r.port === 23 && r.passed));
    assert.deepEqual(scan.unparsedPortMentions, []);
  });

  it("matches the bare transport forms the header advertises", () => {
    // "SSH on TCP 22" was documented as supported but the regex required the
    // literal word "port", so it matched nothing — and, worse, such a mention
    // was not even reported as unparsed. A wrong claim was fully invisible.
    assert.ok(
      scanProseForPortClaims("SSH listens on TCP 22.").results.some(
        (r) => r.protocol === "SSH" && r.port === 22 && r.passed,
      ),
    );
    assert.ok(
      scanProseForPortClaims("DNS uses UDP/53 for queries.").results.some(
        (r) => r.protocol === "DNS" && r.port === 53 && r.passed,
      ),
    );
    assert.ok(
      scanProseForPortClaims("Telnet runs over TCP 22.").results.some(
        (r) => r.protocol === "Telnet" && !r.passed,
      ),
    );
  });

  it("does not read a bare number as a port claim", () => {
    // "512 bytes" and "layer 4" are not port claims. A scanner that treats
    // every integer near a protocol name as a port is the loose matcher this
    // module exists to avoid.
    const scan = scanProseForPortClaims(
      "DNS falls back to TCP when a response exceeds 512 bytes; TCP sits at layer 4.",
    );
    assert.deepEqual(scan.results, []);
    assert.deepEqual(scan.unparsedPortMentions, []);
  });

  it("does not match a protocol name embedded in a longer word", () => {
    // FTP inside SFTP, HTTP inside HTTPS. Word boundaries must hold, or SFTP
    // on 22 gets reported as FTP on the wrong port.
    const scan = scanProseForPortClaims("SFTP uses port 22.");
    assert.ok(scan.results.every((r) => r.passed), JSON.stringify(scan.results));
    assert.ok(!scan.results.some((r) => r.protocol === "FTP"));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Procedural generation
// ═════════════════════════════════════════════════════════════════════════════

describe("procedural subnetting generator", () => {
  it("is deterministic for a seed, so an item can be reproduced from provenance", () => {
    const a = generateSubnetQuestion(12345);
    const b = generateSubnetQuestion(12345);
    assert.deepEqual(a, b);
  });

  it("produces answers that its own verifier agrees with, over 500 seeds", () => {
    for (let seed = 1; seed <= 500; seed++) {
      const q = generateSubnetQuestion(seed, "network-address");
      const check = verifyIpv4Claim({
        cidr: `${q.subnet.address}/${q.subnet.prefix}`,
        network: q.answer,
      });
      assert.equal(check.passed, true, `seed ${seed}: ${q.stem}`);
    }
  });

  it("never emits a distractor equal to the answer", () => {
    for (let seed = 1; seed <= 500; seed++) {
      const q = generateSubnetQuestion(seed);
      assert.ok(!q.distractors.includes(q.answer), `seed ${seed} (${q.kind}) has answer as distractor`);
      assert.ok(q.distractors.length >= 1, `seed ${seed} (${q.kind}) has no distractors`);
    }
  });

  it("computes usable-host answers correctly across every generated prefix", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const q = generateSubnetQuestion(seed, "usable-hosts");
      assert.equal(Number(q.answer), 2 ** (32 - q.subnet.prefix) - 2, `seed ${seed}`);
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// The gate itself
// ═════════════════════════════════════════════════════════════════════════════

describe("verifyArtefact gate", () => {
  it("passes an artefact whose declared claims are all correct", () => {
    const r = verifyArtefact(
      {
        ipv4: [{ cidr: "192.168.1.0/26", usableHosts: 62, broadcast: "192.168.1.63" }],
        ports: [{ protocol: "SSH", port: 22, transport: "tcp" }],
        osi: [{ protocol: "TCP", layer: 4 }],
      },
      { prose: "SSH uses port 22.", requireClaims: true },
    );
    assert.equal(r.passed, true, r.messages.join("; "));
    assert.ok(r.totalChecks > 0);
  });

  it("fails the whole artefact when any single claim is wrong", () => {
    const r = verifyArtefact({
      ipv4: [{ cidr: "192.168.1.0/26", usableHosts: 62 }],
      ports: [{ protocol: "SSH", port: 23 }],
    });
    assert.equal(r.passed, false);
    assert.equal(r.byVerifier["ipv4"]?.passed, true);
    assert.equal(r.byVerifier["ports"]?.passed, false);
  });

  it("fails an artefact that declared nothing to check, when claims are required", () => {
    // Otherwise a generator could earn a clean verification report by asserting
    // nothing — the cheapest possible way to defeat the gate.
    const r = verifyArtefact({}, { requireClaims: true });
    assert.equal(r.passed, false);
    assert.match(r.messages.join(" "), /declared no verifiable claims/);
  });

  it("allows an artefact with no claims when they are not required", () => {
    assert.equal(verifyArtefact({}).passed, true);
  });

  it("catches a wrong prose claim even when the declared claims are clean", () => {
    const r = verifyArtefact(
      { ports: [{ protocol: "SSH", port: 22 }] },
      { prose: "Legacy devices still expose Telnet on port 22." },
    );
    assert.equal(r.passed, false);
  });
});
