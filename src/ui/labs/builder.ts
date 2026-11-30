// Helpers for writing built-in labs. Labs are built with the engine itself and
// network devices are configured by typing real IOS commands, so every lab
// matches the current file format and only uses features the CLI accepts.

import { Network, autoCable, type CableType, type Device, type LinkFault } from "../../engine/network";
import { createDevice, serializeProject, type LabGuide, type NoteRecord, type ProjectFile } from "../../engine/project";
import { Host } from "../../engine/devices/host";
import { Router } from "../../engine/devices/router";
import { Switch } from "../../engine/devices/switch";
import { CliSession } from "../../engine/cli/session";
import type { IosDevice } from "../../engine/devices/ios";

export type LabLevel = "Beginner" | "Intermediate" | "Advanced";
export type LabCategory = "Fundamentals" | "Switching" | "Routing" | "Services" | "Security" | "Troubleshooting";

export const CATEGORIES: { id: LabCategory; blurb: string }[] = [
  { id: "Fundamentals", blurb: "OSI, addressing, ARP, hubs and switches, traffic types" },
  { id: "Switching", blurb: "VLANs, trunks, spanning tree, MTU, neighbor discovery" },
  { id: "Routing", blurb: "Static and dynamic routing, route selection, NAT, WAN" },
  { id: "Services", blurb: "DHCP, DNS, web, syslog and secure management" },
  { id: "Security", blurb: "ACLs, port security, BPDU guard, screened subnets" },
  { id: "Troubleshooting", blurb: "Broken on purpose: find the fault and fix it" },
];

export interface Sample {
  id: string;
  title: string;
  summary: string;
  level: LabLevel;
  category: LabCategory;
  /** CompTIA Network+ (N10-009) objectives, e.g. "5.2". CCNA topics are listed as "CCNA". */
  objectives: string[];
  /** Related lesson id in the learning section. */
  lesson?: string;
  /** Troubleshooting lab: something is broken on purpose. */
  fault?: boolean;
  guide?: LabGuide;
  build: () => ProjectFile;
}

export class B {
  net = new Network();
  notes: NoteRecord[] = [];
  n = 0;

  add<T extends Device>(kind: Parameters<typeof createDevice>[0], name: string, x: number, y: number, variant?: string): T {
    const d = createDevice(kind, `s${++this.n}`, name, variant);
    if (d instanceof Router || d instanceof Switch) d.cfg.hostname = name;
    d.x = x;
    d.y = y;
    this.net.add(d);
    if (d instanceof Router || d instanceof Switch) d.applyConfig();
    return d as T;
  }
  sw(name: string, x: number, y: number) {
    return this.add<Switch>("switch", name, x, y);
  }
  mls(name: string, x: number, y: number) {
    return this.add<Switch>("l3switch", name, x, y);
  }
  router(name: string, x: number, y: number, variant?: "router" | "isr") {
    return this.add<Router>("router", name, x, y, variant);
  }
  hub(name: string, x: number, y: number) {
    return this.add("hub", name, x, y);
  }
  /** End device. Without an address it uses DHCP. */
  pc(name: string, x: number, y: number, ip?: string, gw = "", kind: "pc" | "laptop" | "server" | "printer" | "iot" = "pc", mask = "255.255.255.0", dns = "") {
    const h = this.add<Host>(kind, name, x, y);
    if (ip) {
      h.ipConfig = { mode: "static", ip, mask, gateway: gw, dns };
    } else {
      h.ipConfig = { mode: "dhcp", ip: "", mask: "", gateway: "", dns: "" };
    }
    h.applyConfig();
    return h;
  }
  server(name: string, x: number, y: number, ip: string, gw = "", mask = "255.255.255.0") {
    return this.pc(name, x, y, ip, gw, "server", mask);
  }
  link(a: Device, ap: string, b: Device, bp: string, cable?: CableType, fault?: LinkFault) {
    const pa = a.port(ap);
    const pb = b.port(bp);
    if (!pa || !pb) throw new Error(`Lab builder: no port ${a.hostname} ${ap} or ${b.hostname} ${bp}`);
    const c = cable ?? autoCable(pa, pb);
    if (!c) throw new Error(`Lab builder: no cable fits ${a.hostname} ${ap} - ${b.hostname} ${bp}`);
    const l = this.net.connect(pa, pb, c);
    if (fault) l.fault = fault;
    return l;
  }
  /**
   * Configures a router or switch by typing IOS commands in global
   * configuration mode, then saves to startup-config. Throws on any command
   * the CLI rejects, so a typo in a lab fails the test suite.
   */
  ios(dev: IosDevice, script: string, save = true) {
    const s = new CliSession(dev);
    s.attach(() => {});
    s.open();
    const lines = ["enable", "configure terminal", ...script.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("!")), "end"];
    if (save) lines.push("write memory");
    for (const l of lines) {
      const start = s.buffer.length;
      s.input(l);
      const out = s.buffer.slice(start);
      if (/^\s*% ?(Invalid|Incomplete|Ambiguous|Unknown|Unrecognized|Bad|Error)/im.test(out) || /Invalid input/i.test(out))
        throw new Error(`Lab builder: ${dev.hostname} rejected "${l}": ${out.trim()}`);
    }
    s.detach();
  }
  note(x: number, y: number, text: string, color = "yellow") {
    this.notes.push({ id: `n${this.notes.length}`, x, y, text, color });
  }
  done(name: string, description: string, guide?: LabGuide): ProjectFile {
    return serializeProject(this.net, { name, description, notes: this.notes, view: { x: 120, y: 60, zoom: 1 }, guide });
  }
}

/** Declares a lab. The guide is stored inside the lab file so it survives saving. */
export function lab(def: Omit<Sample, "build" | "guide"> & { guide: Omit<LabGuide, "objectives" | "lesson">; make: (b: B) => void }): Sample {
  const { make, guide, ...meta } = def;
  const full: LabGuide = { ...guide, objectives: meta.objectives.map((o) => (o === "CCNA" ? "CCNA" : `Network+ ${o}`)), ...(meta.lesson ? { lesson: meta.lesson } : {}) };
  return {
    ...meta,
    guide: full,
    build: () => {
      const b = new B();
      make(b);
      return b.done(meta.title, meta.summary, full);
    },
  };
}
