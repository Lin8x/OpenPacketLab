// Reusable diagram builders. Each returns a small, self-contained scene that
// CheatDiagram.svelte draws as SVG, so every entry can have its own picture
// without hand-placing coordinates.

import type { Diagram, DLink, DNode, DStep, Tone } from "./types";

const n = (id: string, kind: DNode["kind"], label: string, x?: number, y?: number, sub?: string, tone?: Tone): DNode => ({ id, kind, label, x, y, sub, tone });

export function seq(nodes: DNode[], steps: DStep[], caption: string): Diagram {
  return { layout: "seq", nodes, steps, caption };
}
export function topo(nodes: DNode[], links: DLink[], caption: string, height?: number): Diagram {
  return { layout: "topo", nodes, links, caption, height };
}

/** ICMP echo request and reply. */
export function echo(src = "PC1", srcIp = "192.168.1.10", dst = "Server", dstIp = "10.0.0.5", caption?: string, srcKind: DNode["kind"] = "pc"): Diagram {
  return seq(
    [n("a", srcKind, src, 0, 0, srcIp), n("r", "router", "Gateway"), n("b", "server", dst, 0, 0, dstIp)],
    [
      { from: "a", to: "r", label: "ICMP Echo Request (type 8)", tone: "blue" },
      { from: "r", to: "b", label: "forwarded, TTL − 1", tone: "blue" },
      { from: "b", to: "r", label: "ICMP Echo Reply (type 0)", tone: "green" },
      { from: "r", to: "a", label: "reply · time=4ms TTL=63", tone: "green" },
    ],
    caption ?? `Each line of output is one round trip from ${src} to ${dstIp} and back.`,
  );
}

/** Traceroute: rising TTL, each hop answers Time Exceeded. */
export function trace(tool = "traceroute", srcKind: DNode["kind"] = "pc"): Diagram {
  return seq(
    [n("a", srcKind, "You"), n("r1", "router", "Hop 1", 0, 0, "192.168.1.1"), n("r2", "router", "Hop 2", 0, 0, "10.0.0.1"), n("d", "server", "Target", 0, 0, "8.8.8.8")],
    [
      { from: "a", to: "r1", label: "probe TTL=1", tone: "blue" },
      { from: "r1", to: "a", label: "ICMP Time Exceeded → hop 1", tone: "orange" },
      { from: "a", to: "r2", label: "probe TTL=2", tone: "blue" },
      { from: "r2", to: "a", label: "ICMP Time Exceeded → hop 2", tone: "orange" },
      { from: "a", to: "d", label: "probe TTL=3", tone: "blue" },
      { from: "d", to: "a", label: tool === "tracert" ? "Echo Reply → done" : "Port Unreachable / Reply → done", tone: "green" },
    ],
    `${tool} raises the TTL by one each round, so every router on the path reveals itself when the TTL runs out.`,
  );
}

/** ARP request (broadcast) and reply (unicast). */
export function arp(caption = "ARP maps an IPv4 address to a MAC address on the local segment. Results are cached for a few minutes."): Diagram {
  return seq(
    [n("a", "pc", "PC1", 0, 0, "192.168.1.10"), n("s", "switch", "Switch"), n("b", "router", "Gateway", 0, 0, "192.168.1.1")],
    [
      { from: "a", to: "s", label: "Who has 192.168.1.1? (to ff:ff:ff:ff:ff:ff)", tone: "orange" },
      { from: "s", to: "b", label: "flooded to every port in the VLAN", tone: "orange", dashed: true },
      { from: "b", to: "a", label: "192.168.1.1 is at 00d0.97aa.0101 (unicast)", tone: "green" },
      { from: "a", to: "a", label: "cache entry added", tone: "gray" },
    ],
    caption,
  );
}

/** DHCP DORA. */
export function dora(relay = false): Diagram {
  const nodes = relay
    ? [n("c", "pc", "Client"), n("r", "router", "Relay", 0, 0, "ip helper-address"), n("s", "server", "DHCP server", 0, 0, "10.0.0.5")]
    : [n("c", "pc", "Client", 0, 0, "0.0.0.0"), n("s", "router", "DHCP server", 0, 0, "192.168.1.1")];
  const mid = relay ? "r" : "s";
  const steps: DStep[] = relay
    ? [
        { from: "c", to: "r", label: "Discover (broadcast)", tone: "orange" },
        { from: "r", to: "s", label: "Discover (unicast, giaddr set)", tone: "blue" },
        { from: "s", to: "r", label: "Offer 192.168.1.20", tone: "green" },
        { from: "r", to: "c", label: "Offer", tone: "green" },
        { from: "c", to: "r", label: "Request → relayed", tone: "orange" },
        { from: "s", to: "c", label: "Ack (via relay)", tone: "green" },
      ]
    : [
        { from: "c", to: mid, label: "Discover (broadcast)", tone: "orange" },
        { from: mid, to: "c", label: "Offer 192.168.1.20", tone: "green" },
        { from: "c", to: mid, label: "Request 192.168.1.20", tone: "orange" },
        { from: mid, to: "c", label: "Ack: lease 1 day, gw, DNS", tone: "green" },
      ];
  return seq(nodes, steps, relay ? "A relay turns the client's broadcast into a unicast to a DHCP server on another subnet." : "DHCP leases an address in four messages: Discover, Offer, Request, Acknowledge (DORA).");
}

/** DNS lookup. */
export function dns(tool = "nslookup", rec = "A"): Diagram {
  return seq(
    [n("c", "pc", "Client"), n("r", "server", "Resolver", 0, 0, "8.8.8.8"), n("a", "server", "Authoritative", 0, 0, "ns1.example.com")],
    [
      { from: "c", to: "r", label: `${tool}: example.com ${rec}? (UDP 53)`, tone: "blue" },
      { from: "r", to: "a", label: "recursive lookup (root → .com → zone)", tone: "blue", dashed: true },
      { from: "a", to: "r", label: `${rec} 93.184.215.14`, tone: "green", dashed: true },
      { from: "r", to: "c", label: "answer (cached for TTL)", tone: "green" },
    ],
    "Your resolver does the legwork and caches the answer for the record's TTL.",
  );
}

/** Sockets: listening ports and established connections. */
export function sockets(tool = "netstat"): Diagram {
  return topo(
    [n("h", "pc", "This host", 12, 38, "192.168.1.10"), n("w", "server", "Web server", 88, 6, ":443"), n("l", "box", "LISTEN :22  :3389", 34, 96, `${tool} shows it`, "purple"), n("x", "server", "Peer", 88, 72, ":51522 → :22")],
    [
      { a: "h", b: "w", label: "ESTABLISHED  :50123 → :443", tone: "green" },
      { a: "h", b: "x", label: "inbound SSH session", tone: "blue", dashed: true },
      { a: "h", b: "l", tone: "purple", dashed: true },
    ],
    `${tool} lists every socket: who is connected to whom, on which ports, and which programs are waiting for connections.`,
    90,
  );
}

/** TCP handshake, used for port tests. */
export function handshake(tool: string, port = 443): Diagram {
  return seq(
    [n("c", "pc", "You"), n("s", "server", "Server", 0, 0, `TCP ${port}`)],
    [
      { from: "c", to: "s", label: "SYN", tone: "blue" },
      { from: "s", to: "c", label: "SYN-ACK  (port open)", tone: "green" },
      { from: "c", to: "s", label: "ACK  → connected", tone: "blue" },
      { from: "s", to: "c", label: "or RST (closed) / silence (filtered)", tone: "red", dashed: true },
    ],
    `${tool} succeeds only if the three-way handshake completes. A reset means closed; no answer usually means a firewall.`,
  );
}

/** IOS command modes ladder. */
export function modes(highlight: string): Diagram {
  const items: [string, string, string][] = [
    ["user", "Router>", "User EXEC"],
    ["priv", "Router#", "Privileged EXEC"],
    ["config", "Router(config)#", "Global configuration"],
    ["sub", "Router(config-if)#", "Interface, line, router…"],
  ];
  const nodes = items.map(([id, p, l], i) => n(id, "box", p, 13 + i * 24.6, 5 + i * 30, l, id === highlight ? "blue" : "gray"));
  const links: DLink[] = [
    { a: "user", b: "priv", label: "enable", tone: "green" },
    { a: "priv", b: "config", label: "configure terminal", tone: "green" },
    { a: "config", b: "sub", label: "interface g0/0", tone: "green" },
  ];
  return topo(nodes, links, "IOS is layered: each level unlocks more commands. exit goes up one level, end (Ctrl+Z) jumps to Privileged EXEC.", 120);
}

/** RAM vs NVRAM. */
export function memory(action: "save" | "show-run" | "show-start" | "erase" | "reload" | "version"): Diagram {
  const tone = (k: string): Tone => (k === action ? "blue" : "gray");
  const nodes = [
    n("ram", "box", "running-config", 20, 30, "RAM · live, lost on reboot", action === "show-run" || action === "save" ? "blue" : "gray"),
    n("nv", "box", "startup-config", 80, 30, "NVRAM · loaded at boot", action === "show-start" || action === "erase" || action === "save" ? "blue" : "gray"),
    n("fl", "box", "IOS image", 50, 80, "flash:  · show version", tone("version")),
  ];
  const links: DLink[] = [
    { a: "ram", b: "nv", label: action === "erase" ? "erase wipes this" : "copy run start", tone: action === "save" ? "green" : "gray", thick: action === "save" },
    { a: "fl", b: "ram", label: "boot loads IOS", tone: action === "reload" || action === "version" ? "orange" : "gray", dashed: true },
  ];
  const cap: Record<typeof action, string> = {
    save: "Your changes live in RAM. Saving copies them to NVRAM so they survive a reload.",
    "show-run": "show running-config prints what the device is doing right now, from RAM.",
    "show-start": "show startup-config prints what will load at the next boot, from NVRAM.",
    erase: "Erasing NVRAM leaves the running config alone until the next reload.",
    reload: "On reload, IOS boots from flash and loads startup-config into RAM. Unsaved changes are gone.",
    version: "show version reports the image in flash, uptime, memory, interfaces and the config register.",
  };
  return topo(nodes, links, cap[action], 80);
}

/** A device and its interface. */
export function iface(label = "G0/0", ip = "192.168.1.1/24", state: "up" | "down" | "admin" = "up", dev: DNode["kind"] = "router", caption?: string): Diagram {
  return topo(
    [n("r", dev, dev === "switch" ? "SW1" : "R1", 25, 50), n("p", "pc", "LAN", 80, 50, "192.168.1.0/24")],
    [{ a: "r", b: "p", aLabel: label, label: state === "up" ? `${ip} · up/up` : state === "admin" ? "administratively down" : "down/down", tone: state === "up" ? "green" : "red", blocked: state !== "up" }],
    caption ?? "Interfaces start shut down on routers. Give them an address and no shutdown to bring Layer 3 up.",
    60,
  );
}

/** Ports in VLANs on a switch. */
export function vlans(caption = "Access ports belong to one VLAN. Hosts in different VLANs can't talk without a router."): Diagram {
  return topo(
    [
      n("s", "switch", "SW1", 50, 18),
      n("a", "pc", "PC1", 12, 80, "VLAN 10", "blue"),
      n("b", "pc", "PC2", 37, 80, "VLAN 10", "blue"),
      n("c", "pc", "PC3", 63, 80, "VLAN 20", "orange"),
      n("d", "printer", "Printer", 88, 80, "VLAN 20", "orange"),
    ],
    [
      { a: "s", b: "a", aLabel: "Fa0/1", tone: "blue" },
      { a: "s", b: "b", aLabel: "Fa0/2", tone: "blue" },
      { a: "s", b: "c", aLabel: "Fa0/3", tone: "orange" },
      { a: "s", b: "d", aLabel: "Fa0/4", tone: "orange" },
    ],
    caption,
    96,
  );
}

/** 802.1Q trunk. */
export function trunk(caption = "A trunk carries many VLANs on one link by adding an 802.1Q tag. The native VLAN crosses untagged."): Diagram {
  return topo(
    [
      n("s1", "switch", "SW1", 22, 30),
      n("s2", "switch", "SW2", 78, 30),
      n("a", "pc", "VLAN 10", 8, 85, "", "blue"),
      n("b", "pc", "VLAN 20", 36, 85, "", "orange"),
      n("c", "pc", "VLAN 10", 64, 85, "", "blue"),
      n("d", "pc", "VLAN 20", 92, 85, "", "orange"),
    ],
    [
      { a: "s1", b: "s2", label: "trunk · tags 10, 20 · native 1", aLabel: "G0/1", bLabel: "G0/1", tone: "purple", thick: true },
      { a: "s1", b: "a", tone: "blue" },
      { a: "s1", b: "b", tone: "orange" },
      { a: "s2", b: "c", tone: "blue" },
      { a: "s2", b: "d", tone: "orange" },
    ],
    caption,
    100,
  );
}

/** Spanning tree triangle. */
export function stp(caption = "STP elects a root bridge (lowest priority, then lowest MAC) and blocks one port so the loop can't storm."): Diagram {
  return topo(
    [n("r", "switch", "SW1", 50, 14, "Root · 24577", "green"), n("a", "switch", "SW2", 18, 82, "32769"), n("b", "switch", "SW3", 82, 82, "32769")],
    [
      { a: "r", b: "a", aLabel: "DP", bLabel: "RP", tone: "green" },
      { a: "r", b: "b", aLabel: "DP", bLabel: "RP", tone: "green" },
      { a: "a", b: "b", aLabel: "DP", bLabel: "ALT (blocking)", tone: "red", blocked: true, dashed: true },
    ],
    caption,
    100,
  );
}

/** MAC learning. */
export function macLearning(caption = "Switches learn the source MAC of every frame and the port it came in on, then forward by destination MAC."): Diagram {
  return topo(
    [
      n("s", "switch", "SW1", 50, 22),
      n("a", "pc", "PC1", 15, 80, "0050.7966.0001"),
      n("b", "pc", "PC2", 50, 80, "0050.7966.0002"),
      n("c", "server", "Server", 85, 80, "0050.7966.0003"),
      n("t", "box", "Fa0/1 …0001 · Fa0/2 …0002", 84, 8, "MAC address table (learned)", "purple"),
    ],
    [
      { a: "s", b: "a", bLabel: "Fa0/1", tone: "green" },
      { a: "s", b: "b", bLabel: "Fa0/2", tone: "green" },
      { a: "s", b: "c", bLabel: "Fa0/3", label: "not learned yet → flood", tone: "orange", dashed: true },
    ],
    caption,
    96,
  );
}

/** Routing table lookup. */
export function routing(kind: "static" | "default" | "table" | "ospf" | "rip" | "eigrp" = "table"): Diagram {
  const caps: Record<typeof kind, string> = {
    static: "A static route tells R1 that 10.2.0.0/16 is reached through next hop 10.0.12.2.",
    default: "The default route 0.0.0.0/0 matches anything no other route does: the gateway of last resort.",
    table: "The router picks the longest prefix that matches the destination, then the lowest administrative distance.",
    ospf: "OSPF routers form neighbors with Hellos, flood link-state ads, and run SPF to find the lowest-cost paths.",
    rip: "RIP routers share their whole table every 30 s. Metric is hop count; 16 means unreachable.",
    eigrp: "EIGRP neighbors exchange routes and keep a backup (feasible successor) for fast failover.",
  };
  const proto = kind === "ospf" ? "OSPF Hello / LSA" : kind === "rip" ? "RIPv2 update" : kind === "eigrp" ? "EIGRP Hello / Update" : kind === "default" ? "0.0.0.0/0 → ISP" : "10.0.12.0/30";
  return topo(
    [
      n("l", "pc", "LAN A", 8, 50, "10.1.0.0/16"),
      n("r1", "router", "R1", 33, 50),
      n("r2", "router", "R2", 67, 50),
      n("x", kind === "default" ? "cloud" : "server", kind === "default" ? "Internet" : "LAN B", 92, 50, kind === "default" ? "" : "10.2.0.0/16"),
    ],
    [
      { a: "l", b: "r1", tone: "gray" },
      { a: "r1", b: "r2", label: proto, aLabel: ".1", bLabel: ".2", tone: kind === "static" || kind === "default" || kind === "table" ? "blue" : "purple", thick: true },
      { a: "r2", b: "x", tone: "gray" },
    ],
    caps[kind],
    60,
  );
}

/** NAT / PAT. */
export function nat(kind: "pat" | "static" | "show" = "pat"): Diagram {
  const inside = kind === "static" ? "192.168.1.10" : "192.168.1.10:50001";
  const outside = kind === "static" ? "203.0.113.10" : "203.0.113.2:1024";
  return topo(
    [
      n("p", kind === "static" ? "server" : "pc", kind === "static" ? "Web server" : "PC1", 10, 50, inside),
      n("r", "router", "R1", 50, 50, "NAT"),
      n("c", "cloud", "Internet", 90, 50),
      n("t", "box", `${inside} ⇄ ${outside}`, 50, 8, "translation table", "purple"),
    ],
    [
      { a: "p", b: "r", aLabel: "", bLabel: "inside", label: `src ${inside}`, tone: "blue" },
      { a: "r", b: "c", aLabel: "outside", label: `src ${outside}`, tone: "green" },
    ],
    kind === "static" ? "Static NAT maps one inside address to one public address permanently, so outside users can reach the server." : kind === "pat" ? "PAT (overload) shares one public address by giving each inside connection its own source port." : "Each row is a live translation: inside local, inside global, outside local, outside global.",
    70,
  );
}

/** ACL filtering. */
export function acl(caption = "ACLs are read top to bottom; the first match wins, and an invisible deny any ends every list."): Diagram {
  return topo(
    [n("a", "pc", "Sales", 10, 25, "10.1.1.0/24"), n("b", "pc", "Guest", 10, 80, "10.9.9.0/24"), n("r", "router", "R1", 50, 52, "ACL in G0/0"), n("s", "server", "Server", 90, 52, "10.0.0.5")],
    [
      { a: "a", b: "r", label: "permit", tone: "green" },
      { a: "b", b: "r", label: "deny", tone: "red", blocked: true },
      { a: "r", b: "s", tone: "green" },
    ],
    caption,
    96,
  );
}

/** Remote management session. */
export function remote(proto: "ssh" | "telnet" = "ssh", caption?: string): Diagram {
  return seq(
    [n("a", "laptop", "Admin"), n("r", "router", "R1", 0, 0, "vty 0 4")],
    proto === "ssh"
      ? [
          { from: "a", to: "r", label: "TCP 22 · key exchange", tone: "blue" },
          { from: "r", to: "a", label: "host key (RSA)", tone: "purple" },
          { from: "a", to: "r", label: "username / password (encrypted)", tone: "green" },
          { from: "r", to: "a", label: "R1> prompt", tone: "green" },
        ]
      : [
          { from: "a", to: "r", label: "TCP 23", tone: "blue" },
          { from: "r", to: "a", label: "Password:", tone: "orange" },
          { from: "a", to: "r", label: "password in clear text", tone: "red" },
          { from: "r", to: "a", label: "R1> prompt", tone: "green" },
        ],
    caption ?? (proto === "ssh" ? "SSH encrypts the whole session. It needs a hostname, a domain name, RSA keys and local users." : "Telnet sends everything, passwords included, in clear text. Use it only in labs."),
  );
}

/** Link aggregation. */
export function etherchannel(caption = "EtherChannel bundles parallel links into one logical port: more bandwidth, and STP sees a single link."): Diagram {
  return topo(
    [n("a", "switch", "SW1", 22, 50), n("b", "switch", "SW2", 78, 50)],
    [
      { a: "a", b: "b", label: "Po1 · LACP · G0/1–2", aLabel: "Po1", bLabel: "Po1", tone: "purple", thick: true },
    ],
    caption,
    50,
  );
}

/** Port security. */
export function portsec(caption = "Port security limits which MAC addresses may use a port. A violation can shut the port (err-disabled)."): Diagram {
  return topo(
    [n("s", "switch", "SW1", 50, 6), n("a", "pc", "PC1", 12, 86, "allowed (sticky)"), n("x", "laptop", "Rogue", 88, 86, "unknown MAC", "red")],
    [
      { a: "s", b: "a", bLabel: "Fa0/1 · secure", tone: "green" },
      { a: "s", b: "x", bLabel: "Fa0/2 · err-disabled", tone: "red", blocked: true },
    ],
    caption,
    96,
  );
}

/** CDP / LLDP discovery. */
export function neighbors(proto = "CDP"): Diagram {
  return topo(
    [n("r", "router", "R1", 20, 40), n("s", "switch", "SW1", 80, 40), n("t", "box", "Device ID · Local Intf · Platform · Port ID", 50, 90, `${proto} neighbor table`, "purple")],
    [{ a: "r", b: "s", label: `${proto} advertisement every ${proto === "CDP" ? 60 : 30} s`, aLabel: "G0/1", bLabel: "Fa0/24", tone: "teal" }],
    `${proto} lets directly connected devices introduce themselves: name, model, port and address. It never crosses a router.`,
    100,
  );
}

/** Sub-interfaces for router-on-a-stick. */
export function roas(): Diagram {
  return topo(
    [n("r", "router", "R1", 12, 20, "G0/0.10 · G0/0.20"), n("s", "switch", "SW1", 58, 20), n("a", "pc", "VLAN 10", 38, 88, "gw 192.168.10.1", "blue"), n("b", "pc", "VLAN 20", 85, 88, "gw 192.168.20.1", "orange")],
    [
      { a: "r", b: "s", label: "802.1Q trunk · tags 10, 20", tone: "purple", thick: true },
      { a: "s", b: "a", tone: "blue" },
      { a: "s", b: "b", tone: "orange" },
    ],
    "Router-on-a-stick: one physical link, one subinterface per VLAN, each tagged with encapsulation dot1q.",
    104,
  );
}

/** Switch virtual interface. */
export function svi(caption = "An SVI (interface vlan) gives the switch an IP address in a VLAN, for management or for routing between VLANs."): Diagram {
  return topo(
    [n("s", "l3switch", "SW1", 50, 8), n("i", "box", "Vlan10 192.168.10.1 · Vlan20 192.168.20.1", 50, 46, "SVIs", "purple"), n("a", "pc", "VLAN 10", 12, 86, "", "blue"), n("b", "pc", "VLAN 20", 88, 86, "", "orange")],
    [
      { a: "s", b: "a", tone: "blue" },
      { a: "s", b: "b", tone: "orange" },
    ],
    caption,
    96,
  );
}

/** Ethernet errors on a link. */
export function errors(): Diagram {
  return topo(
    [n("a", "switch", "SW1", 15, 18, "duplex full"), n("b", "pc", "PC1", 85, 18, "duplex half", "red"), n("e", "box", "runts < 64 B · giants > 1518 B · CRC · late collisions", 50, 92, "input / output errors", "red")],
    [{ a: "a", b: "b", label: "duplex mismatch / bad cable", aLabel: "Fa0/1", tone: "orange", dashed: true }],
    "show interfaces counters reveal Layer 1 and 2 trouble: runts, giants, CRC errors and collisions usually mean a bad cable, duplex mismatch or MTU problem.",
    100,
  );
}

/** Logging / NTP / SNMP type services. */
export function service(label: string, proto: string, server: string, caption: string, tone: Tone = "teal"): Diagram {
  return topo(
    [n("r", "router", "R1", 18, 50), n("s", "server", server, 82, 50, label)],
    [{ a: "r", b: "s", label: proto, tone }],
    caption,
    56,
  );
}

/** Packet capture. */
export function capture(tool: string): Diagram {
  return topo(
    [n("a", "pc", "This host", 18, 40, "eth0 / en0"), n("b", "server", "Server", 82, 40), n("c", "box", "timestamp · src > dst · flags · length", 50, 92, `${tool} sees every packet`, "purple")],
    [{ a: "a", b: "b", label: "packets copied to the capture", tone: "purple" }],
    `${tool} copies packets off the interface so you can see exactly what is on the wire.`,
    104,
  );
}

/** Host addressing view (ipconfig / ip addr). */
export function hostIp(tool: string, os: "windows" | "linux" | "macos" = "windows"): Diagram {
  const nic = os === "windows" ? "Ethernet" : os === "linux" ? "eth0" : "en0";
  return topo(
    [n("h", os === "macos" ? "laptop" : "pc", "This host", 20, 45, `${nic} · 192.168.1.10/24`), n("g", "router", "Default gateway", 55, 45, "192.168.1.1"), n("d", "server", "DNS", 88, 45, "192.168.1.1"), n("c", "box", "IP · mask · gateway · DNS · MAC", 20, 98, tool, "purple")],
    [
      { a: "h", b: "g", tone: "blue" },
      { a: "g", b: "d", tone: "gray", dashed: true },
    ],
    `${tool} shows how this host is set up: if any of the four basics (IP, mask, gateway, DNS) is wrong, traffic goes nowhere.`,
    108,
  );
}

/** Host routing table. */
export function hostRoutes(tool: string): Diagram {
  return topo(
    [n("h", "pc", "This host", 15, 50, "192.168.1.10"), n("g", "router", "Gateway", 55, 25, "192.168.1.1"), n("l", "pc", "Same subnet", 55, 85, "192.168.1.0/24 · on-link"), n("c", "cloud", "Everything else", 90, 25, "0.0.0.0/0")],
    [
      { a: "h", b: "g", label: "default route", tone: "blue" },
      { a: "g", b: "c", tone: "blue" },
      { a: "h", b: "l", label: "direct", tone: "green" },
    ],
    `${tool}: local subnets are delivered directly; anything else goes to the default gateway.`,
    104,
  );
}

/** Wireless client. */
export function wifi(tool: string): Diagram {
  return topo(
    [n("c", "laptop", "This laptop", 18, 50, "RSSI −54 dBm"), n("a", "ap", "Access point", 60, 50, "SSID Lab · ch 36"), n("r", "router", "Router", 92, 50)],
    [
      { a: "c", b: "a", label: "802.11ax · WPA3 · 5 GHz", tone: "teal", dashed: true },
      { a: "a", b: "r", tone: "gray" },
    ],
    `${tool} shows the radio side: SSID, BSSID, channel, band, signal strength and link rate.`,
    60,
  );
}

/** Port scan. */
export function scan(): Diagram {
  return seq(
    [n("a", "laptop", "Scanner"), n("t", "server", "Target", 0, 0, "10.0.0.5")],
    [
      { from: "a", to: "t", label: "SYN :22", tone: "blue" },
      { from: "t", to: "a", label: "SYN-ACK → open", tone: "green" },
      { from: "a", to: "t", label: "SYN :23", tone: "blue" },
      { from: "t", to: "a", label: "RST → closed", tone: "red" },
      { from: "a", to: "t", label: "SYN :3389", tone: "blue", lost: true },
    ],
    "A SYN scan sends half-open connections: SYN-ACK means open, RST means closed, silence means filtered. Scan only networks you are allowed to.",
  );
}

/** Throughput test. */
export function throughput(): Diagram {
  return topo(
    [n("c", "laptop", "Client", 18, 50, "iperf3 -c"), n("s", "server", "Server", 82, 50, "iperf3 -s · :5201")],
    [{ a: "c", b: "s", label: "TCP stream for 10 s → 941 Mbit/s", tone: "green", thick: true }],
    "Throughput tests push real traffic between two hosts you control to measure bandwidth, jitter and loss.",
    56,
  );
}

/** Firewall rules on a host. */
export function hostFirewall(tool: string): Diagram {
  return topo(
    [n("i", "cloud", "Network", 12, 50), n("f", "firewall", "Host firewall", 50, 50, tool), n("h", "server", "Services", 88, 50, ":22 :80")],
    [
      { a: "i", b: "f", label: "inbound", tone: "orange" },
      { a: "f", b: "h", label: "allowed ports only", tone: "green" },
    ],
    "Host firewalls check each packet against ordered rules; the default policy decides the rest.",
    56,
  );
}

/** Interface layer 1 details (ethtool etc). */
export function nic(tool: string): Diagram {
  return topo(
    [n("h", "pc", "This host", 20, 50, "eth0"), n("s", "switch", "Switch", 80, 50, "Gi1/0/7")],
    [{ a: "h", b: "s", label: "1000 Mb/s · full duplex · link detected", aLabel: "eth0", tone: "green" }],
    `${tool} reports what the NIC negotiated with the switch: speed, duplex and whether there is link at all.`,
    56,
  );
}
