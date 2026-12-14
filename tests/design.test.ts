import { describe, expect, it } from "vitest";
import { Lab, routerIf } from "./helpers";
import { buildDesignReport, reportMarkdown, sectionCsv, areaAt } from "../src/design/report";
import type { NoteRecord } from "../src/engine/project";

function office() {
  const lab = new Lab();
  const r = lab.router("R1");
  const sw = lab.sw("SW1");
  const pc1 = lab.pc("PC1", "192.168.10.10", "255.255.255.0", "192.168.10.1");
  const pc2 = lab.pc("PC2", "192.168.10.11", "255.255.255.0", "192.168.20.1");
  routerIf(r, "GigabitEthernet0/0", "192.168.10.1");
  routerIf(r, "GigabitEthernet0/1", "192.168.10.200", "255.255.255.128");
  lab.link(r, "GigabitEthernet0/0", sw, "GigabitEthernet0/1");
  lab.link(pc1, "FastEthernet0", sw, "FastEthernet0/1");
  lab.link(pc2, "FastEthernet0", sw, "FastEthernet0/2");
  pc1.x = 100;
  pc1.y = 100;
  return { lab, r, sw, pc1, pc2 };
}

describe("design report", () => {
  it("builds the inventory, addressing plan, VLANs and cable schedule", () => {
    const { lab } = office();
    const notes: NoteRecord[] = [{ id: "a", x: 0, y: 0, w: 300, h: 300, text: "HQ floor 1\nmore", color: "blue", shape: "area" }];
    const r = buildDesignReport(lab.net, notes);
    expect(r.inventory.map((i) => i.device)).toEqual(["PC1", "PC2", "R1", "SW1"]);
    expect(r.inventory.find((i) => i.device === "PC1")!.area).toBe("HQ floor 1");
    const lan = r.subnets.find((s) => s.network === "192.168.10.0" && s.prefix === 24)!;
    expect(lan.used).toBe(3);
    expect(lan.size).toBe(254);
    expect(lan.gateways).toEqual(["192.168.10.1 (R1)"]);
    expect(r.vlans.find((v) => v.id === 1)!.accessPorts).toBe(3);
    expect(r.cables).toHaveLength(3);
    expect(r.cables[0].cable).toMatch(/Copper/);
  });

  it("flags overlaps, gateways outside the subnet and duplicate addresses", () => {
    const { lab, pc2 } = office();
    const pc3 = lab.pc("PC3", "192.168.10.10", "255.255.255.0", "192.168.10.1");
    void pc3;
    void pc2;
    const texts = buildDesignReport(lab.net).checks.map((c) => `${c.level}: ${c.text}`);
    expect(texts.some((t) => t.startsWith("error") && t.includes("overlap"))).toBe(true);
    expect(texts.some((t) => t.includes("PC2's gateway 192.168.20.1 is outside"))).toBe(true);
    expect(texts.some((t) => t.includes("192.168.10.10 is used twice"))).toBe(true);
    expect(texts.some((t) => t.includes("Not cabled to anything: PC3"))).toBe(true);
  });

  it("exports Markdown and CSV", () => {
    const { lab } = office();
    const r = buildDesignReport(lab.net);
    const md = reportMarkdown(r, "Office");
    expect(md).toContain("# Office: network design");
    expect(md).toContain("## IP addressing plan");
    expect(md).toContain("| 192.168.10.0/24 |");
    const csv = sectionCsv(r, "cables");
    expect(csv.split("\n")[0]).toBe("#,From,Port,To,Port,Cable,Speed,Area");
  });

  it("finds the smallest area around a point", () => {
    const notes: NoteRecord[] = [
      { id: "s", x: 0, y: 0, w: 1000, h: 1000, text: "Site", color: "", shape: "area" },
      { id: "r", x: 10, y: 10, w: 100, h: 100, text: "Rack A", color: "", shape: "area" },
      { id: "n", x: 0, y: 0, text: "a note", color: "" },
    ];
    expect(areaAt(notes, 50, 50)).toBe("Rack A");
    expect(areaAt(notes, 500, 500)).toBe("Site");
    expect(areaAt(notes, 2000, 0)).toBe("");
  });

  it("lists areas with their parent and members, and flags unfiltered zone edges", () => {
    const { lab, pc1 } = office();
    const notes: NoteRecord[] = [
      { id: "s", x: 0, y: 0, w: 1000, h: 1000, text: "HQ", color: "", shape: "area", area: "site" },
      { id: "z", x: 50, y: 50, w: 100, h: 100, text: "Secure", color: "", shape: "area", area: "zone" },
    ];
    pc1.x = 100;
    pc1.y = 100;
    const r = buildDesignReport(lab.net, notes);
    const zone = r.areas.find((a) => a.name === "Secure")!;
    expect(zone.kind).toBe("Security zone");
    expect(zone.parent).toBe("HQ");
    expect(zone.devices).toEqual(["PC1"]);
    expect(r.checks.some((c) => c.text.includes("PC1 links security zone “Secure”"))).toBe(true);
    expect(reportMarkdown(r, "x")).toContain("## Sites and zones");
  });
});
