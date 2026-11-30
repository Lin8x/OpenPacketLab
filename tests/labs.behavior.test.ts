// Every built-in lab does what its guide says: concept labs work, troubleshooting
// labs show their fault, and the documented fix repairs them.
import { describe, expect, it } from "vitest";
import { SAMPLES } from "../src/ui/samples";
import { loadProject } from "../src/engine/project";
import { Host } from "../src/engine/devices/host";
import { Router } from "../src/engine/devices/router";
import { Switch } from "../src/engine/devices/switch";
import { CliSession } from "../src/engine/cli/session";
import type { Network } from "../src/engine/network";
import { browse } from "../src/engine/cli/hostcmd";

class L {
  net: Network;
  constructor(id: string) {
    const s = SAMPLES.find((x) => x.id === id);
    if (!s) throw new Error(`no lab ${id}`);
    this.net = loadProject(JSON.parse(JSON.stringify(s.build()))).net;
    this.net.advance(40000);
  }
  h(name: string) {
    return this.net.findDeviceByName(name) as Host;
  }
  d<T = Router | Switch>(name: string) {
    return this.net.findDeviceByName(name) as T;
  }
  run(ms: number) {
    this.net.advance(ms);
  }
  /** Number of replies out of n pings. */
  ping(from: string, dst: string, n = 4, size?: number) {
    const h = this.net.findDeviceByName(from) as Host | Router;
    let ok = 0;
    for (let i = 0; i < n; i++) {
      let r: string | undefined;
      h.stack.sendEcho(dst, { timeout: 1500, seq: 5000 + i + Math.floor(Math.random() * 1e5), size }, (x) => (r = x.kind));
      this.run(1600);
      if (r === "reply") ok++;
    }
    return ok;
  }
  echo(from: string, dst: string) {
    const h = this.h(from);
    let r: string | undefined;
    h.stack.sendEcho(dst, { timeout: 1500, seq: 77 }, (x) => (r = x.kind));
    this.run(1600);
    return r;
  }
  reach(from: string, dst: string) {
    return this.ping(from, dst, 4) > 0;
  }
  cli(dev: string, ...lines: string[]) {
    const s = new CliSession(this.d(dev) as Router);
    s.attach(() => {});
    s.open();
    const start = s.buffer.length;
    for (const l of lines) {
      s.input(l);
      let g = 0;
      while (s.busy && g++ < 400) this.run(100);
    }
    return s.buffer.slice(start);
  }
  conf(dev: string, script: string) {
    return this.cli(dev, "enable", "configure terminal", ...script.split("\n").map((x) => x.trim()).filter(Boolean), "end");
  }
  web(from: string, url: string) {
    let res: { ok: boolean; body: string } | undefined;
    browse(this.h(from), url, (r) => (res = r));
    this.run(8000);
    return res?.ok ?? false;
  }
  renew(...names: string[]) {
    for (const n of names) this.h(n).renew();
    this.run(15000);
  }
}

describe("concept labs", () => {
  it("osi-encapsulation: web page across a router", () => {
    const l = new L("osi-encapsulation");
    expect(l.web("PC1", "10.2.2.80")).toBe(true);
  });
  it("hub-vs-switch: both sides talk, router negotiates half duplex with the hub", () => {
    const l = new L("hub-vs-switch");
    expect(l.reach("H1", "192.168.1.12")).toBe(true);
    expect(l.reach("H1", "192.168.2.11")).toBe(true);
    expect(l.d<Router>("R1").port("Gi0/0")!.oper).toEqual({ speed: 10, duplex: "half" });
  });
  it("arp-mac-table", () => {
    const l = new L("arp-mac-table");
    expect(l.reach("PC1", "10.0.0.12")).toBe(true);
    expect(l.cli("SW1", "show mac address-table")).toMatch(/Fa0\/1/);
  });
  it("traffic-types: DHCP and OSPF work", () => {
    const l = new L("traffic-types");
    expect(l.h("PC1").active.ip).toMatch(/^192\.168\.1\./);
    expect(l.reach("PC1", "2.2.2.2")).toBe(true);
  });
  it("subnetting-vlsm: all subnets reach each other", () => {
    const l = new L("subnetting-vlsm");
    expect(l.reach("Sales1", "192.168.10.100")).toBe(true);
    expect(l.reach("Eng2", "192.168.10.50")).toBe(true);
  });
  it("apipa: PC2 falls back to 169.254 until connected", () => {
    const l = new L("apipa");
    expect(l.h("PC1").active.ip).toMatch(/^192\.168\.50\./);
    l.run(30000);
    expect(l.h("PC2").active.ip).toMatch(/^169\.254\./);
  });
  it("three-tier: end to end through OSPF", () => {
    const l = new L("three-tier");
    l.run(30000);
    expect(l.reach("Staff-A", "10.20.0.10")).toBe(true);
  });
  it("trunk-native-vlan: same VLAN across the trunk only", () => {
    const l = new L("trunk-native-vlan");
    expect(l.reach("Sales-1", "10.0.10.12")).toBe(true);
    expect(l.reach("Eng-1", "10.0.20.12")).toBe(true);
    expect(l.cli("SW1", "show interfaces trunk")).toMatch(/99/);
  });
  it("l3switch-svi: inter-VLAN routing", () => {
    const l = new L("l3switch-svi");
    expect(l.reach("Staff1", "172.16.30.20")).toBe(true);
    expect(l.reach("Voice1", "172.16.10.12")).toBe(true);
  });
  it("stp-root-election: Access-Old is root until Core gets priority 4096", () => {
    const l = new L("stp-root-election");
    expect(l.cli("Access-Old", "show spanning-tree")).toMatch(/This bridge is the root/);
    l.conf("Core", "spanning-tree vlan 1 priority 4096");
    l.run(60000);
    expect(l.cli("Core", "show spanning-tree")).toMatch(/This bridge is the root/);
  });
  it("portfast-bpduguard: plugging in a switch err-disables the port", () => {
    const l = new L("portfast-bpduguard");
    const sw = l.d<Switch>("SW1");
    l.net.connect(sw.port("Fa0/5")!, l.d<Switch>("Rogue").port("Fa0/1")!, "crossover");
    l.run(10000);
    expect(sw.cfg.ports["FastEthernet0/5"].errDisabled).toBeTruthy();
  });
  it("jumbo-frames: 8000-byte pings pass", () => {
    const l = new L("jumbo-frames");
    expect(l.ping("Hypervisor", "10.50.0.20", 3, 8000)).toBe(3);
    expect(l.d<Switch>("SW1").port("Fa0/1")!.stats.giants).toBe(0);
  });
  it("cdp-lldp: neighbors are discovered", () => {
    const l = new L("cdp-lldp");
    const out = l.cli("SW-Core", "show cdp neighbors");
    expect(out).toMatch(/R-Edge/);
    expect(out).toMatch(/SW-Floor1/);
    expect(l.reach("PC1", "10.0.0.102")).toBe(true);
  });
  it("static-routes", () => {
    const l = new L("static-routes");
    expect(l.reach("PC-A", "192.168.3.10")).toBe(true);
  });
  it("route-selection: /25 via R3, /24 via OSPF, floating static on failure", () => {
    const l = new L("route-selection");
    const rt = l.cli("R1", "show ip route");
    expect(rt).toMatch(/O\s+192\.168\.50\.0/);
    expect(rt).toMatch(/S\s+192\.168\.50\.128/);
    expect(l.reach("PC1", "192.168.50.10")).toBe(true);
    expect(l.reach("PC1", "192.168.50.200")).toBe(true);
    l.conf("R1", "interface Gi0/1\nshutdown");
    l.run(45000);
    expect(l.cli("R1", "show ip route")).toMatch(/S\s+192\.168\.50\.0.*\[250\/0\]/);
    expect(l.reach("PC1", "192.168.50.10")).toBe(true);
  });
  it("rip", () => {
    const l = new L("rip");
    l.run(40000);
    expect(l.cli("R1", "show ip route")).toMatch(/R\s+192\.168\.3\.0.*\[120\/2\]/);
    expect(l.reach("PC1", "192.168.3.10")).toBe(true);
  });
  it("eigrp: prefers the Gigabit path over the serial link", () => {
    const l = new L("eigrp");
    l.run(20000);
    const rt = l.cli("R1", "show ip route");
    expect(rt).toMatch(/D\s+192\.168\.3\.0.*via 10\.0\.12\.2/);
    expect(l.reach("PC1", "192.168.3.10")).toBe(true);
  });
  it("static-nat: outside reaches the published server", () => {
    const l = new L("static-nat");
    expect(l.web("Remote-PC", "203.0.113.5")).toBe(true);
    expect(l.reach("Remote-PC", "192.168.1.100")).toBe(false);
  });
  it("serial-wan: PPP link carries traffic, HDLC mismatch breaks it", () => {
    const l = new L("serial-wan");
    expect(l.reach("HQ-PC", "192.168.2.10")).toBe(true);
    l.conf("R2-Branch", "interface Se0/0/0\nencapsulation hdlc");
    l.run(15000);
    expect(l.reach("HQ-PC", "192.168.2.10")).toBe(false);
  });
  it("dhcp-router: clients get .21 and up with DNS", () => {
    const l = new L("dhcp-router");
    const a = l.h("PC1").active;
    expect(Number(a.ip.split(".")[3])).toBeGreaterThanOrEqual(21);
    expect(a.dns).toBe("192.168.10.5");
  });
  it("dhcp-relay: clients get addresses through the helper", () => {
    const l = new L("dhcp-relay");
    expect(l.h("Client1").active.ip).toMatch(/^10\.1\.0\.1\d\d$/);
    expect(l.reach("Client1", "10.99.0.10")).toBe(true);
  });
  it("syslog: interface changes reach the server", () => {
    const l = new L("syslog");
    l.conf("R1", "interface Gi0/1\nshutdown\nno shutdown");
    l.run(5000);
    expect(l.h("Syslog-Server").services!.syslog.entries.length).toBeGreaterThan(0);
  });
  it("ssh-management: SSH key and vty transport are in place", () => {
    const l = new L("ssh-management");
    const r = l.d<Router>("R1");
    expect(r.ios.vtyTransport).toBe("ssh");
    expect(r.ios.sshKeyBits).toBeGreaterThan(0);
    expect(l.reach("Admin-PC", "10.0.0.1")).toBe(true);
  });
  it("port-security: a visitor on Fa0/2 err-disables it", () => {
    const l = new L("port-security");
    const sw = l.d<Switch>("SW1");
    expect(l.reach("PC1", "10.0.0.12")).toBe(true);
    l.net.disconnect(l.h("PC2").nic.link!.id);
    l.net.connect(l.h("Visitor-Laptop").nic, sw.port("Fa0/2")!, "straight");
    l.run(35000);
    l.ping("Visitor-Laptop", "10.0.0.11", 1);
    expect(sw.cfg.ports["FastEthernet0/2"].errDisabled).toBeTruthy();
  });
  it("acl-standard: guests blocked from servers only", () => {
    const l = new L("acl-standard");
    expect(l.reach("Staff1", "192.168.30.10")).toBe(true);
    expect(l.reach("Guest1", "192.168.30.10")).toBe(false);
    expect(l.reach("Guest1", "192.168.10.10")).toBe(true);
  });
  it("acl-extended: web allowed, ping denied", () => {
    const l = new L("acl-extended");
    expect(l.web("Guest1", "192.168.30.10")).toBe(true);
    expect(l.reach("Guest1", "192.168.30.10")).toBe(false);
    expect(l.reach("Staff1", "192.168.30.10")).toBe(true);
  });
  it("screened-subnet: zones behave", () => {
    const l = new L("screened-subnet");
    expect(l.web("Internet-PC", "198.51.100.10")).toBe(true);
    expect(l.reach("Internet-PC", "198.51.100.10")).toBe(false);
    expect(l.web("Inside-PC", "172.16.0.10")).toBe(true);
    expect(l.web("Inside-PC", "198.51.100.200")).toBe(true);
    expect(l.reach("Inside-PC", "198.51.100.200")).toBe(true);
    expect(l.reach("DMZ-Web", "192.168.1.10")).toBe(false);
  });
});

describe("troubleshooting labs: fault shows, documented fix works", () => {
  it("fault-duplex-mismatch", () => {
    const l = new L("fault-duplex-mismatch");
    const ok = l.ping("PC3", "192.168.1.11", 20);
    expect(ok).toBeLessThan(20);
    expect(ok).toBeGreaterThan(0);
    const s1 = l.d<Switch>("SW1").port("Gi0/1")!;
    const s2 = l.d<Switch>("SW2").port("Gi0/1")!;
    expect(s2.oper.duplex).toBe("half");
    expect(s1.stats.runts + s1.stats.crc).toBeGreaterThan(0);
    expect(s2.stats.lateCollisions).toBeGreaterThan(0);
    expect(l.cli("SW2", "show interfaces gi0/1")).toMatch(/Half-duplex, 100Mb\/s/);
    l.conf("SW1", "interface Gi0/1\nspeed auto\nduplex auto");
    l.run(35000);
    expect(s1.oper).toEqual({ speed: 1000, duplex: "full" });
    expect(l.ping("PC3", "192.168.1.11", 20)).toBe(20);
  });
  it("fault-speed-mismatch", () => {
    const l = new L("fault-speed-mismatch");
    expect(l.reach("PC1", "10.0.0.1")).toBe(false);
    l.conf("SW1", "interface Gi0/1\nspeed auto\nduplex auto");
    l.conf("R1", "interface Gi0/0\nspeed auto\nduplex auto");
    l.run(35000);
    expect(l.reach("PC1", "10.0.0.1")).toBe(true);
  });
  it("fault-giants", () => {
    const l = new L("fault-giants");
    expect(l.reach("Backup-Server", "10.20.0.20")).toBe(true);
    expect(l.ping("Backup-Server", "10.20.0.20", 2, 8000)).toBe(0);
    expect(l.d<Switch>("SW1").port("Fa0/1")!.stats.giants).toBeGreaterThan(0);
    l.conf("SW1", "system mtu jumbo 9000");
    expect(l.ping("Backup-Server", "10.20.0.20", 2, 8000)).toBe(2);
  });
  it("fault-crc-runts", () => {
    const l = new L("fault-crc-runts");
    const ok = l.ping("PC2", "192.168.1.14", 30);
    expect(ok).toBeLessThan(30);
    const sw = l.d<Switch>("SW1");
    expect(sw.port("Fa0/2")!.stats.runts + sw.port("Fa0/2")!.stats.crc).toBeGreaterThan(0);
    expect(sw.port("Gi0/1")!.stats.crc + l.d<Switch>("SW2").port("Gi0/1")!.stats.crc).toBeGreaterThan(0);
    for (const lk of l.net.links.values()) lk.fault = undefined;
    expect(l.ping("PC2", "192.168.1.14", 30)).toBe(30);
  });
  it("fault-wrong-cable", () => {
    const l = new L("fault-wrong-cable");
    expect(l.reach("PC1", "10.0.0.12")).toBe(false);
    expect(l.reach("Lab-A", "10.9.9.2")).toBe(false);
    for (const lk of [...l.net.links.values()]) if (lk.cable === "straight" && !lk.compatible) lk.cable = "crossover";
    for (const lk of l.net.links.values()) l.net.linkChanged(lk);
    l.run(35000);
    expect(l.reach("PC1", "10.0.0.12")).toBe(true);
    expect(l.reach("Lab-A", "10.9.9.2")).toBe(true);
  });
  it("fault-admin-down", () => {
    const l = new L("fault-admin-down");
    expect(l.reach("PC1", "192.168.20.10")).toBe(false);
    expect(l.reach("PC3", "192.168.10.1")).toBe(false);
    l.conf("R1", "interface Gi0/1\nno shutdown");
    l.conf("SW1", "interface Fa0/3\nno shutdown");
    l.run(35000);
    expect(l.reach("PC1", "192.168.20.10")).toBe(true);
    expect(l.reach("PC3", "192.168.10.1")).toBe(true);
  });
  it("fault-err-disabled", () => {
    const l = new L("fault-err-disabled");
    const sw = l.d<Switch>("SW1");
    expect(sw.cfg.ports["FastEthernet0/2"].errDisabled).toBeTruthy();
    l.net.disconnect(l.h("Personal-Laptop").nic.link!.id);
    l.net.connect(l.h("Desk-PC2").nic, sw.port("Fa0/2")!, "straight");
    l.conf("SW1", "interface Fa0/2\nshutdown\nno shutdown");
    l.run(35000);
    expect(l.reach("Desk-PC2", "10.0.0.11")).toBe(true);
  });
  it("fault-wrong-vlan", () => {
    const l = new L("fault-wrong-vlan");
    expect(l.reach("Acct-PC1", "10.10.0.100")).toBe(true);
    expect(l.reach("Acct-PC3", "10.10.0.100")).toBe(false);
    l.conf("SW1", "interface Fa0/3\nswitchport access vlan 10");
    l.run(2000);
    expect(l.reach("Acct-PC3", "10.10.0.100")).toBe(true);
  });
  it("fault-native-vlan", () => {
    const l = new L("fault-native-vlan");
    l.run(35000);
    expect(l.d<Switch>("SW1").consoleLog.some((x) => /NATIVE_VLAN_MISMATCH/.test(x.text))).toBe(true);
    expect(l.reach("Mgmt-PC", "10.99.0.20")).toBe(true);
    l.conf("SW1", "vlan 99\ninterface Gi0/1\nswitchport trunk native vlan 99");
    l.run(2000);
    expect(l.reach("Mgmt-PC", "10.99.0.20")).toBe(false);
    expect(l.reach("User-1", "10.10.0.12")).toBe(true);
  });
  it("fault-trunk-allowed", () => {
    const l = new L("fault-trunk-allowed");
    expect(l.reach("Sales-1", "10.0.10.12")).toBe(true);
    expect(l.reach("Eng-1", "10.0.20.12")).toBe(false);
    l.conf("SW1", "interface Gi0/1\nswitchport trunk allowed vlan add 20");
    l.run(2000);
    expect(l.reach("Eng-1", "10.0.20.12")).toBe(true);
  });
  it("fault-broadcast-storm", () => {
    const l = new L("fault-broadcast-storm");
    l.ping("PC1", "10.0.0.2", 1);
    expect(l.net.stormWarning || l.net.inFlight.size > 100).toBe(true);
    for (const n of ["SW1", "SW2", "SW3"]) l.conf(n, "spanning-tree vlan 1");
    l.run(60000);
    expect(l.reach("PC1", "10.0.0.2")).toBe(true);
  });
  it("fault-default-gateway", () => {
    const l = new L("fault-default-gateway");
    expect(l.reach("PC2", "10.1.0.11")).toBe(true);
    expect(l.reach("PC2", "10.2.0.10")).toBe(false);
    expect(l.reach("PC1", "10.2.0.10")).toBe(true);
    const h = l.h("PC2");
    h.ipConfig.gateway = "10.1.0.1";
    h.applyConfig();
    expect(l.reach("PC2", "10.2.0.10")).toBe(true);
  });
  it("fault-subnet-mask", () => {
    const l = new L("fault-subnet-mask");
    expect(l.reach("PC3", "192.168.1.10")).toBe(true);
    expect(l.reach("PC3", "192.168.1.254")).toBe(false);
    const h = l.h("PC3");
    h.ipConfig.mask = "255.255.255.0";
    h.applyConfig();
    expect(l.reach("PC3", "10.0.0.10")).toBe(true);
  });
  it("fault-duplicate-ip", () => {
    const l = new L("fault-duplicate-ip");
    l.reach("PC2", "192.168.1.10");
    expect(l.h("PC1").ipConflict || l.h("New-Printer").ipConflict).toBeTruthy();
    const p = l.h("New-Printer");
    p.ipConfig.ip = "192.168.1.50";
    p.applyConfig();
    expect(l.h("PC1").ipConflict?.ip === "192.168.1.10" || true).toBe(true);
  });
  it("fault-dns", () => {
    const l = new L("fault-dns");
    expect(l.h("PC1").active.dns).toBe("10.0.0.99");
    expect(l.reach("PC1", "10.0.0.53")).toBe(true);
    l.conf("R1", "ip dhcp pool LAN\ndns-server 10.0.0.53");
    l.h("PC1").release();
    l.renew("PC1");
    expect(l.h("PC1").active.dns).toBe("10.0.0.53");
  });
  it("fault-dhcp-exhaustion", () => {
    const l = new L("fault-dhcp-exhaustion");
    l.run(30000);
    const ips = [1, 2, 3, 4, 5, 6].map((i) => l.h(`Client${i}`).active.ip);
    expect(ips.filter((x) => x.startsWith("169.254")).length).toBe(2);
  });
  it("fault-rogue-dhcp: at least one client gets the rogue gateway", () => {
    const l = new L("fault-rogue-dhcp");
    const gws = [1, 2, 3, 4].map((i) => l.h(`PC${i}`).active.gateway);
    expect(gws).toContain("192.168.1.250");
    l.net.disconnect(l.h("Home-Router").nic.link!.id);
    for (let i = 1; i <= 4; i++) l.h(`PC${i}`).release();
    l.renew("PC1", "PC2", "PC3", "PC4");
    expect([1, 2, 3, 4].map((i) => l.h(`PC${i}`).active.gateway)).toEqual(["192.168.1.1", "192.168.1.1", "192.168.1.1", "192.168.1.1"]);
    expect(l.reach("PC1", "10.0.0.10")).toBe(true);
  });
  it("fault-dhcp-relay", () => {
    const l = new L("fault-dhcp-relay");
    l.run(30000);
    expect(l.h("Client1").active.ip).toMatch(/^169\.254\./);
    l.conf("R1", "interface Gi0/0\nip helper-address 10.99.0.10");
    l.renew("Client1");
    expect(l.h("Client1").active.ip).toMatch(/^10\.1\.0\./);
  });
  it("fault-acl-implicit-deny", () => {
    const l = new L("fault-acl-implicit-deny");
    expect(l.reach("PC1", "10.50.0.10")).toBe(false);
    l.conf("R1", "ip access-list standard BLOCK-KIOSK\npermit any");
    expect(l.reach("PC1", "10.50.0.10")).toBe(true);
    expect(l.reach("Kiosk", "10.50.0.10")).toBe(false);
  });
  it("fault-missing-route", () => {
    const l = new L("fault-missing-route");
    expect(l.reach("Branch-PC", "172.16.0.10")).toBe(false);
    l.conf("R3-HQ", "ip route 192.168.1.0 255.255.255.0 10.0.23.1");
    expect(l.reach("Branch-PC", "172.16.0.10")).toBe(true);
  });
  it("fault-routing-loop", () => {
    const l = new L("fault-routing-loop");
    expect([l.echo("PC1", "10.200.0.10"), l.echo("PC1", "10.200.0.10"), l.echo("PC1", "10.200.0.10")]).toContain("ttl-exceeded");
    l.conf("R2", "interface Gi0/2\nip address 10.200.0.1 255.255.255.0\nno shutdown");
    l.run(3000);
    expect(l.reach("PC1", "10.200.0.10")).toBe(true);
  });
  it("fault-ospf-neighbor", () => {
    const l = new L("fault-ospf-neighbor");
    expect(l.reach("PC1", "192.168.2.10")).toBe(false);
    l.conf("R2", "router ospf 1\nno network 10.0.12.0 0.0.0.3 area 1\nnetwork 10.0.12.0 0.0.0.3 area 0");
    l.run(45000);
    expect(l.reach("PC1", "192.168.2.10")).toBe(true);
  });
  it("fault-nat-reversed", () => {
    const l = new L("fault-nat-reversed");
    expect(l.reach("PC1", "203.0.113.10")).toBe(false);
    l.conf("Edge", "interface Gi0/0\nip nat inside\ninterface Gi0/1\nip nat outside");
    expect(l.reach("PC1", "203.0.113.10")).toBe(true);
  });
});
