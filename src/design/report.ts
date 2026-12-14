// Design report: the documents a network architect keeps next to the
// diagram (inventory, IP addressing plan, VLAN table, cable schedule and
// design checks), built from the lab as it stands.

import { CABLE_LABEL, type Device, type Network } from "../engine/network";
import { Host } from "../engine/devices/host";
import { Router } from "../engine/devices/router";
import { Switch, Hub } from "../engine/devices/switch";
import { broadcastOf, intToIp, ipToInt, isValidIp, isValidMask, maskToPrefix, networkOf } from "../engine/addr";
import type { NoteRecord } from "../engine/project";
import { AREA_KINDS, areaKind, contains, isArea } from "./areas";

export interface InventoryRow {
  device: string;
  role: string;
  model: string;
  /** Area (site, zone, rack…) drawn around the device on the canvas. */
  area: string;
  portsUsed: number;
  portsTotal: number;
  powered: boolean;
  managementIp: string;
}

export interface AddressRow {
  device: string;
  iface: string;
  ip: string;
  prefix: number;
  method: "static" | "dhcp" | "apipa";
  vlan?: number;
  description: string;
}

export interface SubnetRow {
  network: string;
  prefix: number;
  mask: string;
  broadcast: string;
  /** Usable host addresses in the subnet. */
  size: number;
  used: number;
  vlan?: number;
  gateways: string[];
  members: string[];
}

export interface VlanRow {
  id: number;
  name: string;
  switches: string[];
  accessPorts: number;
  trunks: number;
  svi: string;
  subnet: string;
}

export interface AreaRow {
  name: string;
  kind: string;
  parent: string;
  devices: string[];
}

export interface CableRow {
  a: string;
  aPort: string;
  b: string;
  bPort: string;
  cable: string;
  speed: string;
  areas: string;
}

export type CheckLevel = "error" | "warning" | "info";
export interface DesignCheck {
  level: CheckLevel;
  text: string;
}

export interface DesignReport {
  inventory: InventoryRow[];
  addresses: AddressRow[];
  subnets: SubnetRow[];
  vlans: VlanRow[];
  cables: CableRow[];
  areas: AreaRow[];
  checks: DesignCheck[];
  summary: { devices: number; links: number; subnets: number; vlans: number; areas: number };
}

const ROLE: Record<string, string> = {
  router: "Router",
  switch: "Access switch",
  l3switch: "Distribution / core switch",
  hub: "Hub",
  pc: "Workstation",
  laptop: "Workstation",
  server: "Server",
  printer: "Printer",
  phone: "Mobile",
  tablet: "Mobile",
  iot: "IoT",
  ap: "Wireless AP",
  firewall: "Firewall",
  cloud: "WAN / cloud",
};

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** The smallest area note that contains the point, or "". */
export function areaAt(notes: NoteRecord[], x: number, y: number): string {
  let best: NoteRecord | undefined;
  for (const n of notes) {
    if (n.shape !== "area" || !n.w || !n.h) continue;
    if (x < n.x || y < n.y || x > n.x + n.w || y > n.y + n.h) continue;
    if (!best || n.w * n.h < best.w! * best.h!) best = n;
  }
  return best ? best.text.split("\n")[0].trim() : "";
}

function addressesOf(d: Device): AddressRow[] {
  const out: AddressRow[] = [];
  if (d instanceof Host) {
    const ip = d.active.ip || (d.ipConfig.mode === "static" ? d.ipConfig.ip : "");
    const mask = d.active.ip ? d.active.mask : d.ipConfig.mask;
    if (isValidIp(ip) && isValidMask(mask))
      out.push({ device: d.hostname, iface: d.nic.name, ip, prefix: maskToPrefix(mask), method: d.ipConfig.mode === "dhcp" ? (ip.startsWith("169.254.") ? "apipa" : "dhcp") : "static", description: "" });
    else if (d.ipConfig.mode === "dhcp") out.push({ device: d.hostname, iface: d.nic.name, ip: "", prefix: 0, method: "dhcp", description: "Waiting for a DHCP lease" });
  } else if (d instanceof Router) {
    for (const [name, c] of Object.entries(d.cfg.interfaces)) {
      if (!isValidIp(c.ip) || !isValidMask(c.mask)) continue;
      out.push({ device: d.hostname, iface: name, ip: c.ip!, prefix: maskToPrefix(c.mask!), method: "static", vlan: c.dot1q, description: c.description ?? "" });
    }
  } else if (d instanceof Switch) {
    for (const [vlan, c] of Object.entries(d.cfg.svis)) {
      if (!isValidIp(c.ip) || !isValidMask(c.mask)) continue;
      out.push({ device: d.hostname, iface: `Vlan${vlan}`, ip: c.ip!, prefix: maskToPrefix(c.mask!), method: "static", vlan: Number(vlan), description: c.description ?? "" });
    }
    for (const [name, c] of Object.entries(d.cfg.ports)) {
      const pc = c as { ip?: string; mask?: string; description?: string };
      if (!isValidIp(pc.ip) || !isValidMask(pc.mask)) continue;
      out.push({ device: d.hostname, iface: name, ip: pc.ip!, prefix: maskToPrefix(pc.mask!), method: "static", description: pc.description ?? "" });
    }
  }
  return out.sort((a, b) => byName(a.iface, b.iface));
}

function maskOf(prefix: number) {
  return prefix === 0 ? "0.0.0.0" : intToIp((0xffffffff << (32 - prefix)) >>> 0);
}

function usable(prefix: number) {
  if (prefix >= 32) return 1;
  if (prefix === 31) return 2;
  return 2 ** (32 - prefix) - 2;
}

export function buildDesignReport(net: Network, notes: NoteRecord[] = []): DesignReport {
  const devices = [...net.devices.values()].sort((a, b) => byName(a.hostname, b.hostname));
  const checks: DesignCheck[] = [];
  const addresses = devices.flatMap(addressesOf);

  // Inventory ---------------------------------------------------------------
  const inventory: InventoryRow[] = devices.map((d) => {
    const real = d.ports.filter((p) => p.media !== "console");
    const mgmt = addresses.find((a) => a.device === d.hostname && a.ip && !/^loopback/i.test(a.iface));
    return {
      device: d.hostname,
      role: ROLE[d.kind] ?? d.kind,
      model: d.model,
      area: areaAt(notes, d.x, d.y),
      portsUsed: real.filter((p) => p.link).length,
      portsTotal: real.length,
      powered: d.powered,
      managementIp: mgmt ? `${mgmt.ip}/${mgmt.prefix}` : "",
    };
  });

  // Subnets -----------------------------------------------------------------
  const subnetMap = new Map<string, SubnetRow>();
  const seenIp = new Map<string, string>();
  for (const a of addresses) {
    if (!a.ip) continue;
    const owner = `${a.device} ${a.iface}`;
    const prev = seenIp.get(a.ip);
    if (prev && prev.split(" ")[0] !== a.device) checks.push({ level: "error", text: `${a.ip} is used twice: on ${prev} and ${owner}.` });
    seenIp.set(a.ip, owner);
    if (a.method === "apipa") checks.push({ level: "warning", text: `${a.device} fell back to ${a.ip} because no DHCP server answered.` });
    if (/^loopback/i.test(a.iface)) continue;
    const mask = maskOf(a.prefix);
    const network = networkOf(a.ip, mask);
    const key = `${network}/${a.prefix}`;
    let s = subnetMap.get(key);
    if (!s) {
      s = { network, prefix: a.prefix, mask, broadcast: broadcastOf(a.ip, mask), size: usable(a.prefix), used: 0, gateways: [], members: [] };
      subnetMap.set(key, s);
    }
    s.used++;
    s.members.push(owner);
    if (a.vlan !== undefined) s.vlan = a.vlan;
    const dev = net.devices.get([...net.devices.values()].find((d) => d.hostname === a.device)?.id ?? "");
    if (dev instanceof Router || dev instanceof Switch) s.gateways.push(`${a.ip} (${a.device})`);
    if (a.prefix < 31 && (a.ip === network || a.ip === s.broadcast)) checks.push({ level: "error", text: `${owner} uses ${a.ip}, which is the ${a.ip === network ? "network" : "broadcast"} address of ${key}.` });
  }
  const subnets = [...subnetMap.values()].sort((a, b) => ipToInt(a.network) - ipToInt(b.network) || a.prefix - b.prefix);

  // Overlaps: different subnets whose ranges intersect.
  for (let i = 0; i < subnets.length; i++)
    for (let j = i + 1; j < subnets.length; j++) {
      const a = subnets[i];
      const b = subnets[j];
      const aEnd = ipToInt(a.network) + 2 ** (32 - a.prefix) - 1;
      if (ipToInt(b.network) <= aEnd) checks.push({ level: "error", text: `${a.network}/${a.prefix} and ${b.network}/${b.prefix} overlap. Hosts in one will not reach the other.` });
    }
  for (const s of subnets) {
    const pct = s.used / s.size;
    if (s.prefix < 31 && pct >= 0.8) checks.push({ level: "warning", text: `${s.network}/${s.prefix} is ${Math.round(pct * 100)}% used. Plan a larger subnet before it runs out.` });
    if (s.prefix <= 16 && s.used < 50) checks.push({ level: "info", text: `${s.network}/${s.prefix} has room for ${s.size.toLocaleString()} hosts but holds ${s.used}. A smaller prefix wastes less address space.` });
  }

  // Hosts: gateway in their own subnet.
  for (const d of devices) {
    if (!(d instanceof Host)) continue;
    const ip = d.active.ip || d.ipConfig.ip;
    const mask = d.active.ip ? d.active.mask : d.ipConfig.mask;
    const gw = d.active.ip ? d.active.gateway : d.ipConfig.gateway;
    if (!isValidIp(ip) || !isValidMask(mask)) {
      if (d.nic.link && d.ipConfig.mode === "static") checks.push({ level: "warning", text: `${d.hostname} is cabled but has no IP address.` });
      continue;
    }
    if (!gw || gw === "0.0.0.0") {
      if (subnets.length > 1) checks.push({ level: "info", text: `${d.hostname} has no default gateway, so it can only reach its own subnet.` });
    } else if (networkOf(gw, mask) !== networkOf(ip, mask)) checks.push({ level: "error", text: `${d.hostname}'s gateway ${gw} is outside its subnet ${networkOf(ip, mask)}/${maskToPrefix(mask)}.` });
    else if (!seenIp.has(gw)) checks.push({ level: "warning", text: `${d.hostname}'s gateway ${gw} is not configured on any device.` });
  }

  // VLANs -------------------------------------------------------------------
  const vlanMap = new Map<number, VlanRow>();
  const trunkLinks = new Map<number, Set<string>>();
  const switches = devices.filter((d): d is Switch => d instanceof Switch);
  for (const sw of switches) {
    for (const [id, name] of Object.entries(sw.cfg.vlans)) {
      const n = Number(id);
      if (n >= 1002 && n <= 1005) continue;
      let v = vlanMap.get(n);
      if (!v) vlanMap.set(n, (v = { id: n, name, switches: [], accessPorts: 0, trunks: 0, svi: "", subnet: "" }));
      v.switches.push(sw.hostname);
    }
    for (const p of sw.ports) {
      if (p.media === "console") continue;
      const mode = sw.opMode(p);
      if (mode === "access" && p.link) {
        const v = vlanMap.get(sw.portCfg(p).accessVlan);
        if (v) v.accessPorts++;
        else checks.push({ level: "error", text: `${sw.hostname} ${p.short} is in VLAN ${sw.portCfg(p).accessVlan}, which does not exist on that switch.` });
      } else if (mode === "trunk" && p.link) {
        for (const id of sw.portVlans(p)) {
          if (!trunkLinks.has(id)) trunkLinks.set(id, new Set());
          trunkLinks.get(id)!.add(p.link.id);
        }
      }
    }
  }
  for (const a of addresses) {
    if (a.vlan === undefined) continue;
    const v = vlanMap.get(a.vlan);
    if (!v) continue;
    if (!v.svi) v.svi = `${a.ip} (${a.device} ${a.iface})`;
    v.subnet = `${networkOf(a.ip, maskOf(a.prefix))}/${a.prefix}`;
  }
  for (const v of vlanMap.values()) v.trunks = trunkLinks.get(v.id)?.size ?? 0;
  const vlans = [...vlanMap.values()].sort((a, b) => a.id - b.id);
  for (const v of vlans) if (v.id !== 1 && v.accessPorts && !v.svi && switches.length) checks.push({ level: "info", text: `VLAN ${v.id} (${v.name}) has hosts but no gateway (SVI or router subinterface), so it is isolated.` });

  // Cables ------------------------------------------------------------------
  const cables: CableRow[] = [...net.links.values()]
    .map((l) => {
      const aArea = areaAt(notes, l.a.device.x, l.a.device.y);
      const bArea = areaAt(notes, l.b.device.x, l.b.device.y);
      const speed = Math.min(l.a.speed, l.b.speed);
      return {
        a: l.a.device.hostname,
        aPort: l.a.name,
        b: l.b.device.hostname,
        bPort: l.b.name,
        cable: CABLE_LABEL[l.cable],
        speed: l.cable === "serial" ? "Serial" : l.cable === "console" ? "" : speed >= 1000 ? `${speed / 1000} Gbps` : `${speed} Mbps`,
        areas: aArea === bArea ? aArea : [aArea || "—", bArea || "—"].join(" ↔ "),
      };
    })
    .sort((x, y) => byName(x.a, y.a) || byName(x.aPort, y.aPort));

  // Physical design checks.
  for (const d of devices) if (d instanceof Hub && d.ports.some((p) => p.link)) checks.push({ level: "info", text: `${d.hostname} is a hub: one collision domain at half duplex. A switch is the modern choice.` });
  for (const d of devices) {
    const real = d.ports.filter((p) => p.media !== "console");
    if (d instanceof Switch && real.length && real.filter((p) => p.link).length / real.length >= 0.9) checks.push({ level: "warning", text: `${d.hostname} has ${real.filter((p) => !p.link).length} free ports left. Leave room to grow.` });
  }
  const unplugged = devices.filter((d) => d.ports.some((p) => p.media !== "console") && !d.ports.some((p) => p.link));
  if (unplugged.length) checks.push({ level: "warning", text: `Not cabled to anything: ${unplugged.map((d) => d.hostname).join(", ")}.` });

  // Areas -------------------------------------------------------------------
  const areaNotes = notes.filter(isArea);
  const areas: AreaRow[] = areaNotes.map((a) => {
    const parents = areaNotes.filter((b) => b !== a && contains(b, a.x, a.y) && contains(b, a.x + a.w!, a.y + a.h!) && b.w! * b.h! > a.w! * a.h!);
    parents.sort((x, y) => x.w! * x.h! - y.w! * y.h!);
    return {
      name: a.text.split("\n")[0].trim(),
      kind: AREA_KINDS[areaKind(a)].label,
      parent: parents[0]?.text.split("\n")[0].trim() ?? "",
      devices: devices.filter((d) => areaAt(notes, d.x, d.y) === a.text.split("\n")[0].trim()).map((d) => d.hostname),
    };
  });
  for (const z of areaNotes.filter((a) => areaKind(a) === "zone")) {
    const inside = devices.filter((d) => contains(z, d.x, d.y));
    for (const l of net.links.values()) {
      const ai = inside.includes(l.a.device);
      const bi = inside.includes(l.b.device);
      if (ai === bi) continue;
      const edge = ai ? l.a.device : l.b.device;
      if (edge instanceof Host || edge instanceof Switch && !edge.cfg.ipRouting) checks.push({ level: "warning", text: `${edge.hostname} links security zone “${z.text}” to the outside without a router or firewall in between, so nothing filters that traffic.` });
    }
  }

  const order: Record<CheckLevel, number> = { error: 0, warning: 1, info: 2 };
  checks.sort((a, b) => order[a.level] - order[b.level]);

  return {
    inventory,
    addresses,
    subnets,
    vlans,
    cables,
    areas,
    checks,
    summary: { devices: devices.length, links: net.links.size, subnets: subnets.length, vlans: vlans.length, areas: areaNotes.length },
  };
}

// Export ---------------------------------------------------------------------

function mdTable(head: string[], rows: (string | number)[][]): string {
  const esc = (v: string | number) => String(v).replace(/\|/g, "\\|").replace(/\n/g, " ");
  return [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map(esc).join(" | ")} |`)].join("\n");
}

export const SECTIONS = {
  inventory: (r: DesignReport) => ({
    title: "Device inventory",
    head: ["Device", "Role", "Model", "Area", "Ports used", "Management IP"],
    rows: r.inventory.map((i) => [i.device, i.role, i.model, i.area, `${i.portsUsed}/${i.portsTotal}`, i.managementIp]),
  }),
  subnets: (r: DesignReport) => ({
    title: "IP addressing plan",
    head: ["Subnet", "Mask", "VLAN", "Usable", "Used", "Gateway", "Members"],
    rows: r.subnets.map((s) => [`${s.network}/${s.prefix}`, s.mask, s.vlan ?? "", s.size, s.used, s.gateways.join(", "), s.members.join(", ")]),
  }),
  addresses: (r: DesignReport) => ({
    title: "Interface addresses",
    head: ["Device", "Interface", "Address", "Method", "VLAN", "Description"],
    rows: r.addresses.map((a) => [a.device, a.iface, a.ip ? `${a.ip}/${a.prefix}` : "", a.method.toUpperCase(), a.vlan ?? "", a.description]),
  }),
  vlans: (r: DesignReport) => ({
    title: "VLANs",
    head: ["VLAN", "Name", "Switches", "Access ports", "Trunks", "Gateway", "Subnet"],
    rows: r.vlans.map((v) => [v.id, v.name, v.switches.join(", "), v.accessPorts, v.trunks, v.svi, v.subnet]),
  }),
  areas: (r: DesignReport) => ({
    title: "Sites and zones",
    head: ["Area", "Type", "Inside", "Devices"],
    rows: r.areas.map((a) => [a.name, a.kind, a.parent, a.devices.join(", ")]),
  }),
  cables: (r: DesignReport) => ({
    title: "Cable schedule",
    head: ["#", "From", "Port", "To", "Port", "Cable", "Speed", "Area"],
    rows: r.cables.map((c, i) => [i + 1, c.a, c.aPort, c.b, c.bPort, c.cable, c.speed, c.areas]),
  }),
} as const;

export type SectionId = keyof typeof SECTIONS;

export function reportMarkdown(r: DesignReport, name: string, description = ""): string {
  const out = [`# ${name}: network design`, ""];
  if (description) out.push(description, "");
  out.push(`${r.summary.devices} devices, ${r.summary.links} links, ${r.summary.subnets} subnets, ${r.summary.vlans} VLANs. Generated by OpenPacketLab on ${new Date().toISOString().slice(0, 10)}.`, "");
  for (const id of Object.keys(SECTIONS) as SectionId[]) {
    const s = SECTIONS[id](r);
    out.push(`## ${s.title}`, "", s.rows.length ? mdTable(s.head, s.rows) : "_None._", "");
  }
  out.push("## Design checks", "");
  if (!r.checks.length) out.push("No problems found.");
  for (const c of r.checks) out.push(`- **${c.level === "error" ? "Problem" : c.level === "warning" ? "Warning" : "Note"}:** ${c.text}`);
  return out.join("\n") + "\n";
}

export function sectionCsv(r: DesignReport, id: SectionId): string {
  const s = SECTIONS[id](r);
  const cell = (v: string | number) => {
    const t = String(v);
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return [s.head, ...s.rows].map((row) => row.map(cell).join(",")).join("\n") + "\n";
}
