import { describe, expect, it } from "vitest";
import { Lab } from "./helpers";
import { CliSession } from "../src/engine/cli/session";
import { HostPrompt } from "../src/engine/cli/hostcmd";
import { ENTRIES, ALIASES, entry, search, type Entry } from "../src/cheatsheet";
import { LESSONS } from "../src/learn";
import type { Router } from "../src/engine/devices/router";
import type { Switch } from "../src/engine/devices/switch";

const PROMPT = /^([A-Za-z0-9_-]+)(\(([a-z0-9-]+)\))?([>#])\s?(.*)$/;
const ERROR = /% ?(Invalid input|Incomplete command|Ambiguous command|Unknown command|Invalid interface)|Translating "/;
/** Entries for "both" that only make sense on routers or multilayer switches are checked on a router. */
const GENERIC = new Set(["Modes & navigation", "Device setup", "Saving & files", "Discovery", "Troubleshooting"]);

/** Commands to reach the mode the example's first prompt is in. */
function preamble(sub: string | undefined, sw: boolean): string[] {
  const base = ["enable", "configure terminal"];
  switch (sub) {
    case undefined: return [];
    case "config": return base;
    case "config-if": return [...base, sw ? "interface fa0/1" : "interface g0/0"];
    case "config-if-range": return [...base, "interface range fa0/1 - 2"];
    case "config-subif": return [...base, "interface g0/0.10"];
    case "config-line": return [...base, "line vty 0 4"];
    case "config-router": return [...base, "router ospf 1"];
    case "config-vlan": return [...base, "vlan 10"];
    case "dhcp-config": return [...base, "ip dhcp pool LAN"];
    case "config-ext-nacl": return [...base, "ip access-list extended TEST"];
    default: throw new Error(`no preamble for (${sub})`);
  }
}

/** Typed commands from an IOS example transcript. */
function iosCommands(e: Entry) {
  const lines = e.example.split("\n").map((l) => l.match(PROMPT)).filter((m): m is RegExpMatchArray => !!m && !!m[5]);
  // "?" help is answered live by the terminal, not entered as a command.
  return { first: lines[0], cmds: lines.map((m) => m[5]).filter((c) => !c.endsWith("?")) };
}

function runIos(e: Entry, kind: "router" | "switch") {
  const lab = new Lab();
  const l3 = kind === "switch" && /ip routing|gi1\/0\/|no switchport/.test(e.example);
  const dev = kind === "router" ? lab.router("R1") : l3 ? lab.add<Switch>("l3switch", "SW1") : lab.sw("SW1");
  const s = new CliSession(dev as Router | Switch);
  s.attach(() => {});
  s.open();
  const { first, cmds: raw } = iosCommands(e);
  // Examples written for a switch name Fa ports; on a router use its Gigabit ports.
  // Examples written for a router name G0/x ports; on an access switch use its Fa ports.
  const cmds = raw.map((c) =>
    kind === "router" ? c.replace(/\bfa0\/(\d+)/gi, (_m, n) => `g0/${Number(n) - 1}`) : l3 ? c : c.replace(/\bg0\/(\d)\b/gi, (_m, n) => `fa0/${Number(n) + 1}`),
  );
  const sub = first?.[3];
  const pre = first?.[4] === "#" && !sub ? ["enable"] : preamble(sub, kind === "switch");
  const start = s.buffer.length;
  for (const l of [...pre, ...cmds]) {
    s.input(l);
    let guard = 0;
    while (s.busy && guard++ < 200) lab.run(100);
    if (s.pending) s.input("");
    if (s.busy) s.abort?.();
  }
  return s.buffer.slice(start);
}

describe("command cheatsheet", () => {
  it("has unique ids and valid cross references", () => {
    const ids = new Set<string>();
    for (const e of ENTRIES) {
      expect(ids.has(e.id), `duplicate id ${e.id}`).toBe(false);
      ids.add(e.id);
      expect(e.id).toMatch(/^[a-z0-9-]+$/);
    }
    for (const e of ENTRIES) for (const r of e.related ?? []) expect(entry(r), `${e.id} → ${r}`).toBeTruthy();
  });

  it("gives every entry an explanation, example and a well-formed diagram", () => {
    for (const e of ENTRIES) {
      expect(e.summary.length, e.id).toBeGreaterThan(10);
      expect(e.explain.length, e.id).toBeGreaterThan(30);
      expect(e.example.trim().length, e.id).toBeGreaterThan(0);
      const nodes = new Set(e.diagram.nodes.map((n) => n.id));
      expect(nodes.size, e.id).toBe(e.diagram.nodes.length);
      for (const l of e.diagram.links ?? []) expect(nodes.has(l.a) && nodes.has(l.b), `${e.id} link ${l.a}-${l.b}`).toBe(true);
      for (const s of e.diagram.steps ?? []) expect(nodes.has(s.from) && nodes.has(s.to), `${e.id} step ${s.from}-${s.to}`).toBe(true);
      if (e.platform === "ios") expect(e.mode && e.device, e.id).toBeTruthy();
    }
  });

  it("covers routers, switches and every desktop OS", () => {
    const count = (p: string) => ENTRIES.filter((e) => e.platform === p).length;
    expect(count("ios")).toBeGreaterThan(80);
    expect(count("windows")).toBeGreaterThan(15);
    expect(count("linux")).toBeGreaterThan(20);
    expect(count("macos")).toBeGreaterThan(8);
    expect(ENTRIES.filter((e) => e.device === "switch").length).toBeGreaterThan(25);
  });

  it("links to real lessons, and every lesson command opens an entry", () => {
    for (const [a, id] of Object.entries(ALIASES)) expect(entry(id) && entry(a)?.id, `alias ${a}`).toBe(id);
    for (const e of ENTRIES) for (const l of e.lessons ?? []) expect(LESSONS.has(l), `${e.id} → lesson ${l}`).toBe(true);
    for (const l of LESSONS.values()) for (const c of l.commands ?? []) expect(entry(c), `lesson ${l.id} → ${c}`).toBeTruthy();
  });

  it("searches syntax, titles and explanations", () => {
    expect(search({ q: "show vlan" })[0].id).toBe("show-vlan-brief");
    expect(search({ q: "giants" }).map((e) => e.id)).toContain("show-interfaces");
    expect(search({ q: "dns", platform: "macos" }).every((e) => e.platform === "macos")).toBe(true);
    expect(search({ simOnly: true }).every((e) => e.sim)).toBe(true);
  });

  // The "Works in OpenPacketLab" badge must be honest: each flagged example
  // runs cleanly in the simulated CLI, on the kind of device it is for.
  for (const e of ENTRIES.filter((x) => x.sim && x.platform === "ios")) {
    it(`simulator accepts: ${e.id}`, () => {
      const kinds: ("router" | "switch")[] = e.device === "both" ? (GENERIC.has(e.category) ? ["router", "switch"] : ["router"]) : [e.device!];
      for (const k of kinds) {
        const out = runIos(e, k);
        expect(out, `${e.id} on ${k}:\n${out}`).not.toMatch(ERROR);
      }
    });
  }

  for (const e of ENTRIES.filter((x) => x.sim && x.platform === "windows")) {
    it(`PC command prompt accepts: ${e.id}`, () => {
      const lab = new Lab();
      const pc = lab.pc("PC1", "192.168.1.10", "255.255.255.0", "192.168.1.1");
      const p = new HostPrompt(pc);
      p.attach(() => {});
      p.open();
      for (const line of e.example.split("\n").filter((l) => l.startsWith("C:\\> "))) {
        const start = p.buffer.length;
        p.input(line.slice(5));
        let guard = 0;
        while (p.busy && guard++ < 300) lab.run(100);
        if (p.busy) p.abort();
        expect(p.buffer.slice(start), `${e.id}: ${line}`).not.toMatch(/Invalid Command|Usage:/);
      }
    });
  }

  it("flags IOS examples the simulator rejects as not simulated", () => {
    const wrong: string[] = [];
    for (const e of ENTRIES.filter((x) => !x.sim && x.platform === "ios")) {
      const k = e.device === "switch" ? "switch" : "router";
      if (!ERROR.test(runIos(e, k))) wrong.push(e.id);
    }
    // Anything listed here runs cleanly and could be marked sim: true.
    expect(wrong).toEqual([]);
  });
});
