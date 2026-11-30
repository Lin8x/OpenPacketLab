import { describe, expect, it } from "vitest";
import { Lab } from "./helpers";
import type { Host } from "../src/engine/devices/host";
import { CliSession as IosSession } from "../src/engine/cli/session";

function pings(lab: Lab, h: Host, dst: string, n: number, size?: number) {
  let ok = 0;
  for (let i = 0; i < n; i++) {
    let r: string | undefined;
    h.stack.sendEcho(dst, { timeout: 1000, seq: 1000 + i, size }, (x) => (r = x.kind));
    lab.run(1100);
    if (r === "reply") ok++;
  }
  return ok;
}

describe("physical layer", () => {
  it("auto-negotiates full duplex at the common speed", () => {
    const lab = new Lab();
    const sw = lab.sw("SW1");
    const a = lab.pc("A", "10.0.0.1");
    lab.link(a, "Fa0", sw, "Fa0/1");
    lab.run(100);
    expect(a.nic.oper).toEqual({ speed: 100, duplex: "full" });
  });

  it("duplex mismatch: late collisions on the half side, runts and CRC on the full side", () => {
    const lab = new Lab();
    const sw = lab.sw("SW1");
    const a = lab.pc("A", "10.0.0.1");
    const b = lab.pc("B", "10.0.0.2");
    lab.link(a, "Fa0", sw, "Fa0/1");
    lab.link(b, "Fa0", sw, "Fa0/2");
    sw.cfg.ports["FastEthernet0/1"].speed = "100";
    sw.cfg.ports["FastEthernet0/1"].duplex = "full";
    sw.applyConfig();
    lab.net.linkChanged(a.nic.link!);
    lab.run(40000);
    expect(a.nic.oper.duplex).toBe("half");
    expect(a.nic.link!.duplexMismatch).toBe(true);
    const ok = pings(lab, a, "10.0.0.2", 20);
    expect(ok).toBeGreaterThan(5);
    expect(ok).toBeLessThan(20);
    const swp = sw.port("Fa0/1")!;
    expect(swp.stats.runts).toBeGreaterThan(0);
    expect(swp.stats.crc).toBeGreaterThan(0);
    expect(a.nic.stats.lateCollisions).toBeGreaterThan(0);
  });

  it("speed mismatch keeps the link down", () => {
    const lab = new Lab();
    const sw = lab.sw("SW1");
    const r = lab.router("R1");
    lab.link(r, "Gi0/0", sw, "Gi0/1");
    r.ifCfg("GigabitEthernet0/0").shutdown = false;
    r.ifCfg("GigabitEthernet0/0").speed = 100;
    r.ifCfg("GigabitEthernet0/0").duplex = "full";
    r.applyConfig();
    sw.cfg.ports["GigabitEthernet0/1"].speed = "1000";
    sw.cfg.ports["GigabitEthernet0/1"].duplex = "full";
    sw.applyConfig();
    lab.net.linkChanged(r.port("Gi0/0")!.link!);
    expect(r.port("Gi0/0")!.isUp).toBe(false);
    sw.cfg.ports["GigabitEthernet0/1"].speed = "auto";
    sw.cfg.ports["GigabitEthernet0/1"].duplex = "auto";
    sw.applyConfig();
    expect(r.port("Gi0/0")!.isUp).toBe(true);
  });

  it("jumbo frames become giants on a 1500-byte switch", () => {
    const lab = new Lab();
    const sw = lab.sw("SW1");
    const a = lab.server("A", "10.0.0.1");
    const b = lab.server("B", "10.0.0.2");
    lab.link(a, "Fa0", sw, "Fa0/1");
    lab.link(b, "Fa0", sw, "Fa0/2");
    for (const h of [a, b]) {
      h.nicConfig.mtu = 9000;
      h.applyNic();
    }
    lab.run(40000);
    expect(pings(lab, a, "10.0.0.2", 2)).toBe(2);
    expect(pings(lab, a, "10.0.0.2", 3, 8000)).toBe(0);
    expect(sw.port("Fa0/1")!.stats.giants).toBeGreaterThan(0);
    const s = new IosSession(sw);
    s.input("enable");
    s.input("configure terminal");
    s.input("system mtu jumbo 9000");
    expect(pings(lab, a, "10.0.0.2", 3, 8000)).toBe(3);
  });

  it("a damaged cable produces CRC errors", () => {
    const lab = new Lab();
    const sw = lab.sw("SW1");
    const a = lab.pc("A", "10.0.0.1");
    const b = lab.pc("B", "10.0.0.2");
    const l = lab.link(a, "Fa0", sw, "Fa0/1");
    lab.link(b, "Fa0", sw, "Fa0/2");
    lab.run(40000);
    l.fault = "attenuation";
    const ok = pings(lab, a, "10.0.0.2", 20);
    expect(ok).toBeLessThan(20);
    expect(sw.port("Fa0/1")!.stats.crc + a.nic.stats.crc).toBeGreaterThan(0);
  });

  it("detects a duplicate IP address", () => {
    const lab = new Lab();
    const sw = lab.sw("SW1");
    const a = lab.pc("A", "10.0.0.1");
    const b = lab.pc("B", "10.0.0.1");
    lab.link(a, "Fa0", sw, "Fa0/1");
    lab.run(40000);
    lab.link(b, "Fa0", sw, "Fa0/2");
    lab.run(35000);
    expect(a.ipConflict?.ip).toBe("10.0.0.1");
  });
});
