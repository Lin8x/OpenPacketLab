// Imports Packet Tracer files (.pkt, .pka) into an OpenPacketLab project: devices, positions,
// cabling, IOS configurations and host IP settings. Anything without an equivalent is listed in
// the import report instead of being dropped silently.
import { Network, type CableType, type Device, type DeviceKind } from "../engine/network";
import { createDevice, serializeProject, type ProjectFile } from "../engine/project";
import { Router } from "../engine/devices/router";
import { Switch } from "../engine/devices/switch";
import { Host } from "../engine/devices/host";
import { IosDevice } from "../engine/devices/ios";
import { CliSession } from "../engine/cli/session";
import { decodePacketTracer } from "./pktcodec";
import { child, descendants, kids, parseXml, textAt, type XNode } from "./xml";

export interface ImportReport {
  sourceVersion: string;
  devices: number;
  links: number;
  configLines: number;
  skippedDevices: string[];
  skippedLinks: string[];
  unsupportedCommands: { device: string; command: string }[];
  notes: string[];
}

interface PtDevice {
  index: number;
  ref: string;
  type: string;
  model: string;
  name: string;
  powered: boolean;
  x: number;
  y: number;
  running: string[];
  startup: string[];
  ip: string;
  mask: string;
  dhcp: boolean;
  gateway: string;
  dns: string;
}

interface PtLink {
  from: string;
  fromPort: string;
  to: string;
  toPort: string;
  cable: string;
}

const HOST_KINDS: Record<string, DeviceKind> = {
  pc: "pc",
  laptop: "laptop",
  server: "server",
  printer: "printer",
  tabletpc: "tablet",
  pda: "phone",
  smartphone: "phone",
  ipphone: "phone",
  homevoip: "phone",
  analogphone: "phone",
  tv: "iot",
  wirelessenddevice: "laptop",
  wiredenddevice: "pc",
  thing: "iot",
  mcu: "iot",
  sbc: "iot",
};

function kindFor(type: string): DeviceKind | null {
  const t = type.toLowerCase().replace(/[\s_-]/g, "");
  if (t === "router") return "router";
  if (t === "switch" || t === "bridge") return "switch";
  if (t === "multilayerswitch") return "l3switch";
  if (t === "hub" || t === "repeater") return "hub";
  return HOST_KINDS[t] ?? null;
}

function cableFor(type: string): { cable: CableType; dceAtFrom?: boolean } | null {
  switch (type) {
    case "eStraightThrough":
      return { cable: "straight" };
    case "eCrossOver":
      return { cable: "crossover" };
    case "eFiber":
      return { cable: "fiber" };
    case "eSerialDCE":
      return { cable: "serial", dceAtFrom: true };
    case "eSerialDTE":
      return { cable: "serial", dceAtFrom: false };
    case "eConsole":
      return { cable: "console" };
    case "eAutoCable":
    case "":
      return { cable: "straight" };
    default:
      return null;
  }
}

function lines(n: XNode | undefined): string[] {
  return kids(n, "LINE").map((l) => l.text.replace(/\r/g, ""));
}

function readDevices(net: XNode): PtDevice[] {
  return kids(child(net, "DEVICES"), "DEVICE").map((d, index) => {
    const engine = child(d, "ENGINE");
    const typeNode = child(engine, "TYPE");
    // The first port that carries an address is the host's NIC.
    const ports = descendants(engine ?? d, "PORT");
    const nic = ports.find((p) => textAt(p, "IP")) ?? ports.find((p) => textAt(p, "PORT_DHCP_ENABLE") === "true") ?? ports[0];
    const num = (s: string) => (Number.isFinite(parseFloat(s)) ? parseFloat(s) : 0);
    return {
      index,
      ref: textAt(engine, "SAVE_REF_ID"),
      type: typeNode?.text.trim() ?? "",
      model: typeNode?.attrs.model ?? "",
      name: textAt(engine, "NAME") || `Device${index}`,
      powered: textAt(engine, "POWER") !== "false",
      x: num(textAt(d, "WORKSPACE/LOGICAL/X")),
      y: num(textAt(d, "WORKSPACE/LOGICAL/Y")),
      running: lines(child(engine, "RUNNINGCONFIG")),
      startup: lines(child(engine, "STARTUPCONFIG")),
      ip: textAt(nic, "IP"),
      mask: textAt(nic, "SUBNET"),
      dhcp: textAt(nic, "PORT_DHCP_ENABLE") === "true",
      gateway: textAt(engine, "GATEWAY") || textAt(nic, "PORT_GATEWAY"),
      dns: textAt(engine, "DNS_CLIENT/SERVER_IP") || textAt(nic, "PORT_DNS"),
    };
  });
}

function readLinks(net: XNode): PtLink[] {
  return kids(child(net, "LINKS"), "LINK").map((l) => {
    const cable = child(l, "CABLE");
    const ports = kids(cable, "PORT");
    const types = kids(cable, "TYPE");
    return {
      from: textAt(cable, "FROM"),
      fromPort: ports[0]?.text.trim() ?? "",
      to: textAt(cable, "TO"),
      toPort: ports[1]?.text.trim() ?? "",
      cable: types[types.length - 1]?.text.trim() ?? textAt(l, "TYPE"),
    };
  });
}

// ------------------------------------------------------------------ interface names

const naturalKey = (s: string) => s.replace(/\d+/g, (d) => d.padStart(4, "0"));
const IF_RE = /\b((?:Fast|Gigabit|TenGigabit|TwoGigabit|FortyGigabit)?Ethernet|Serial)(\d+(?:\/\d+)*)/g;

function interfacesIn(lines: string[], extra: string[]): string[] {
  const set = new Set<string>();
  for (const s of [...lines, ...extra]) for (const m of s.matchAll(IF_RE)) set.add(m[1] + m[2]);
  return [...set];
}

/** Maps Packet Tracer interface names onto this device's ports. */
function portMap(dev: Device, ptNames: string[]): Map<string, string> {
  const map = new Map<string, string>();
  const ours = dev.ports.filter((p) => p.media !== "console").map((p) => p.name);
  const has = (n: string) => ours.includes(n);
  for (const n of ptNames) if (has(n)) map.set(n, n);

  if (dev instanceof Switch && dev.layer3) {
    for (const n of ptNames) {
      if (map.has(n)) continue;
      const fa = /^(?:Fast|Gigabit)Ethernet0\/(\d+)$/.exec(n);
      if (/^FastEthernet0\/\d+$/.test(n) && fa && has(`GigabitEthernet1/0/${fa[1]}`)) map.set(n, `GigabitEthernet1/0/${fa[1]}`);
      else if (/^GigabitEthernet0\/\d+$/.test(n) && fa && has(`GigabitEthernet1/1/${fa[1]}`)) map.set(n, `GigabitEthernet1/1/${fa[1]}`);
    }
  } else if (dev instanceof Switch) {
    for (const n of ptNames) {
      if (map.has(n)) continue;
      const m = /^(?:Fast|Gigabit)Ethernet1\/0\/(\d+)$/.exec(n);
      if (m && has(`FastEthernet0/${m[1]}`)) map.set(n, `FastEthernet0/${m[1]}`);
      const up = /^GigabitEthernet1\/1\/(\d+)$/.exec(n);
      if (up && has(`GigabitEthernet0/${up[1]}`)) map.set(n, `GigabitEthernet0/${up[1]}`);
    }
  } else if (dev instanceof Host) {
    for (const n of ptNames) if (!map.has(n) && /Ethernet/.test(n)) map.set(n, dev.nic.name);
  }

  // Whatever is left (routers, odd models): pair remaining names with free ports of the same family, in order.
  const used = new Set(map.values());
  const left = ptNames.filter((n) => !map.has(n)).sort((a, b) => naturalKey(a).localeCompare(naturalKey(b)));
  for (const family of ["eth", "serial"] as const) {
    const free = ours.filter((o) => !used.has(o) && (family === "serial" ? /^Serial/.test(o) : /Ethernet|^Port/.test(o)));
    for (const n of left.filter((x) => (family === "serial" ? /^Serial/.test(x) : /Ethernet/.test(x)))) {
      const target = free.shift();
      if (!target) break;
      map.set(n, target);
      used.add(target);
    }
  }
  return map;
}

function renameInterfaces(line: string, map: Map<string, string>): string {
  return line.replace(IF_RE, (whole, a: string, b: string) => map.get(a + b) ?? whole);
}

// ------------------------------------------------------------------ configs

const SKIP = [/^!/, /^version\s/, /^end$/, /^Building configuration/, /^Current configuration/, /^\s*$/];

function applyIos(dev: IosDevice, cfg: string[], map: Map<string, string>, report: ImportReport) {
  const s = new CliSession(dev);
  s.attach(() => {});
  s.mode = "priv";
  s.input("configure terminal");
  for (const raw of cfg) {
    if (SKIP.some((r) => r.test(raw.trim()))) continue;
    const line = renameInterfaces(raw, map);
    const before = s.buffer.length;
    s.input(line.trim());
    report.configLines++;
    const out = s.buffer.slice(before);
    if (/% (Invalid|Incomplete|Ambiguous|Unrecognized)/.test(out)) report.unsupportedCommands.push({ device: dev.hostname, command: line.trim() });
  }
  s.input("end");
  s.detach();
}

// ------------------------------------------------------------------ import

/** Converts Packet Tracer XML into an OpenPacketLab project. */
export function convertPacketTracerXml(xml: string, name = "Imported lab"): { project: ProjectFile; report: ImportReport } {
  const root = parseXml(xml);
  const pt = child(root, "PACKETTRACER5") ?? root.children[0];
  const network = child(pt, "NETWORK");
  if (!network) throw new Error("The file has no network in it.");
  const report: ImportReport = { sourceVersion: textAt(pt, "VERSION"), devices: 0, links: 0, configLines: 0, skippedDevices: [], skippedLinks: [], unsupportedCommands: [], notes: [] };
  const ptDevices = readDevices(network);
  const ptLinks = readLinks(network);
  const net = new Network();
  const byRef = new Map<string, { pt: PtDevice; dev: Device; map: Map<string, string> }>();

  // Place devices so the top-left one sits near the canvas origin.
  const placed = ptDevices.filter((d) => kindFor(d.type));
  const minX = Math.min(...placed.map((d) => d.x), 0);
  const minY = Math.min(...placed.map((d) => d.y), 0);
  const names = new Set<string>();

  for (const d of ptDevices) {
    const kind = kindFor(d.type);
    if (!kind) {
      if (!/power distribution|patch panel|wall mount|rack|shelf/i.test(d.type)) report.skippedDevices.push(`${d.name} (${d.model || d.type})`);
      continue;
    }
    const linkPorts = ptLinks.flatMap((l) => [l.from === d.ref || l.from === String(d.index) ? l.fromPort : "", l.to === d.ref || l.to === String(d.index) ? l.toPort : ""]).filter(Boolean);
    const cfg = d.running.length ? d.running : d.startup;
    const ifNames = interfacesIn(cfg, linkPorts);
    let variant: string | undefined;
    if (kind === "router") {
      const eth = ifNames.filter((n) => /Ethernet/.test(n)).length;
      variant = eth > 3 ? "isr" : "router";
    }
    let hostname = d.name.replace(/\s+/g, "-");
    while (names.has(hostname)) hostname += "_";
    names.add(hostname);
    const id = `pt${d.index}`;
    const dev = createDevice(kind, id, hostname, variant);
    dev.x = Math.round(d.x - minX + 80);
    dev.y = Math.round(d.y - minY + 80);
    dev.powered = d.powered;
    net.add(dev);
    const map = portMap(dev, ifNames);
    byRef.set(d.ref || String(d.index), { pt: d, dev, map });
    if (d.ref) byRef.set(String(d.index), { pt: d, dev, map });

    if (dev instanceof IosDevice && cfg.length) {
      applyIos(dev, cfg, map, report);
      // Packet Tracer shows its own device name on the canvas; keep it when the config uses a default hostname.
      if (/^(Router|Switch)$/i.test(dev.hostname)) dev.hostname = hostname;
      if (d.startup.length) {
        const s = new CliSession(dev);
        s.attach(() => {});
        s.mode = "priv";
        s.input("copy running-config startup-config");
        s.input("");
        s.detach();
      }
    } else if (dev instanceof Host) {
      dev.ipConfig = d.dhcp ? { mode: "dhcp", ip: "", mask: "", gateway: "", dns: "" } : { mode: "static", ip: d.ip, mask: d.mask, gateway: d.gateway, dns: d.dns };
      dev.applyConfig();
    }
    report.devices++;
  }

  for (const l of ptLinks) {
    const a = byRef.get(l.from);
    const b = byRef.get(l.to);
    const label = `${a?.pt.name ?? "?"} ${l.fromPort} ↔ ${b?.pt.name ?? "?"} ${l.toPort}`;
    if (!a || !b) {
      report.skippedLinks.push(`${label} (device not imported)`);
      continue;
    }
    const c = cableFor(l.cable);
    if (!c) {
      report.skippedLinks.push(`${label} (${l.cable.replace(/^e/, "")} cable)`);
      continue;
    }
    const pa = a.dev.port(a.map.get(l.fromPort) ?? l.fromPort);
    const pb = b.dev.port(b.map.get(l.toPort) ?? l.toPort);
    if (!pa || !pb || pa.link || pb.link) {
      report.skippedLinks.push(`${label} (no matching port)`);
      continue;
    }
    try {
      if (c.cable === "serial" && c.dceAtFrom === false) net.connect(pb, pa, c.cable);
      else net.connect(pa, pb, c.cable);
      report.links++;
    } catch (e) {
      report.skippedLinks.push(`${label} (${(e as Error).message})`);
    }
  }

  const renamed = [...byRef.values()].filter((v, i, all) => all.findIndex((x) => x.dev === v.dev) === i).filter((v) => [...v.map].some(([k, val]) => k !== val));
  if (renamed.length) report.notes.push(`Interfaces were renamed to match OpenPacketLab models on: ${renamed.map((r) => r.dev.hostname).join(", ")}.`);

  const project = serializeProject(net, { name, description: `Imported from Packet Tracer ${report.sourceVersion}`.trim() });
  return { project, report };
}

export async function importPacketTracer(file: Uint8Array, filename: string) {
  const xml = await decodePacketTracer(file);
  const name = filename.replace(/\.(pkt|pka|pkz|xml)$/i, "") || "Imported lab";
  return convertPacketTracerXml(xml, name);
}

export function isPacketTracerFile(name: string) {
  return /\.(pkt|pka|pkz)$/i.test(name);
}
