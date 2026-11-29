import { describe, expect, it } from "vitest";
import { createCipheriv } from "node:crypto";
import { Twofish } from "../src/interop/twofish";
import { eaxDecrypt, eaxEncrypt } from "../src/interop/eax";
import { decodePacketTracer, encodePacketTracer } from "../src/interop/pktcodec";

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
const unhex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map((x) => parseInt(x, 16)));

describe("ciphers", () => {
  it("Twofish matches the published vectors for 128, 192 and 256-bit keys", () => {
    expect(hex(new Twofish(new Uint8Array(16)).encrypt(new Uint8Array(16)))).toBe("9F589F5CF6122C32B6BFEC2F2AE8C35A");
    expect(hex(new Twofish(unhex("0123456789ABCDEFFEDCBA98765432100011223344556677")).encrypt(new Uint8Array(16)))).toBe("CFD1D2E5A9BE9CDF501F13B892BD2248");
    expect(hex(new Twofish(unhex("0123456789ABCDEFFEDCBA987654321000112233445566778899AABBCCDDEEFF")).encrypt(new Uint8Array(16)))).toBe("37527BE0052334B89F0CFCCAE87CFA20");
  });

  it("EAX matches the published AES vectors", () => {
    const aes = (key: string) => ({
      encrypt: (b: Uint8Array) => {
        const c = createCipheriv("aes-128-ecb", unhex(key), null);
        c.setAutoPadding(false);
        return new Uint8Array(Buffer.concat([c.update(b), c.final()]));
      },
    });
    const v = [
      ["233952DEE4D5ED5F9B9C6D6FF80FF478", "62EC67F9C3A4A407FCB2A8C49031A8B3", "6BFB914FD07EAE6B", "", "E037830E8389F27B025A2D6527E79D01"],
      ["91945D3F4DCBEE0BF45EF52255F095A4", "BECAF043B0A23D843194BA972C66DEBD", "FA3BFD4806EB53FA", "F7FB", "19DD5C4C9331049D0BDAB0277408F67967E5"],
      ["01F74AD64077F2E704C0F60ADA3DD523", "70C3DB4F0D26368400A10ED05D2BFF5E", "234A3463C1264AC6", "1A47CB4933", "D851D5BAE03A59F238A23E39199DC9266626C40F80"],
    ];
    for (const [k, n, h, m, out] of v) {
      expect(hex(eaxEncrypt(aes(k), unhex(n), unhex(m), unhex(h)))).toBe(out);
      expect(hex(eaxDecrypt(aes(k), unhex(n), unhex(out), unhex(h))!)).toBe(m);
    }
  });
});

describe("Packet Tracer container", () => {
  it("round-trips XML through the 5.0+ format", async () => {
    const xml = '<?xml version="1.0"?><PACKETTRACER5><VERSION>8.2.2.0400</VERSION><NETWORK/></PACKETTRACER5>';
    const enc = await encodePacketTracer(xml);
    expect(new TextDecoder().decode(enc)).not.toContain("PACKETTRACER");
    expect(await decodePacketTracer(enc)).toBe(xml);
  });

  it("rejects files that are not Packet Tracer files", async () => {
    await expect(decodePacketTracer(new TextEncoder().encode("hello world, not a pkt"))).rejects.toThrow(/Packet Tracer/);
  });
});

import { importPacketTracer } from "../src/interop/packettracer";
import { loadProject } from "../src/engine/project";
import { Router } from "../src/engine/devices/router";
import { Host } from "../src/engine/devices/host";
import { runningConfig } from "../src/engine/cli/show";

const dev = (i: number, type: string, model: string, name: string, x: number, y: number, inner = "") => `
   <DEVICE>
    <ENGINE>
     <TYPE customModel="" model="${model}">${type}</TYPE>
     <NAME translate="true">${name}</NAME>
     <POWER>true</POWER>
     ${inner}
     <SAVE_REF_ID>save-ref-id:${1000 + i}</SAVE_REF_ID>
    </ENGINE>
    <WORKSPACE><LOGICAL><X>${x}</X><Y>${y}</Y></LOGICAL></WORKSPACE>
   </DEVICE>`;
const cfg = (lines: string[]) => `<RUNNINGCONFIG>${lines.map((l) => `<LINE>${l.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</LINE>`).join("")}</RUNNINGCONFIG>`;
const link = (from: number, fp: string, to: number, tp: string, type: string) => `
   <LINK><TYPE>eCopper</TYPE><CABLE><LENGTH>1</LENGTH><FROM>save-ref-id:${1000 + from}</FROM><PORT>${fp}</PORT><TO>save-ref-id:${1000 + to}</TO><PORT>${tp}</PORT><TYPE>${type}</TYPE></CABLE></LINK>`;

const SAMPLE = `<PACKETTRACER5><VERSION>8.2.2.0400</VERSION><NETWORK><DEVICES>
${dev(0, "Router", "1841", "HQ", 300, 100, cfg(["!", "version 15.1", "hostname HQ", "!", "interface FastEthernet0/0", " ip address 192.168.1.1 255.255.255.0", " no shutdown", "!", "interface FastEthernet0/1", " ip address 192.168.2.1 255.255.255.0", " no shutdown", "!", "interface Serial0/1/0", " ip address 10.0.0.1 255.255.255.252", " clock rate 64000", " no shutdown", "!", "ip dhcp pool LAN", " network 192.168.1.0 255.255.255.0", " default-router 192.168.1.1", "!", "crypto isakmp policy 10", "!", "end"]))}
${dev(1, "Router", "1841", "Branch", 600, 100, cfg(["hostname Branch", "interface Serial0/1/0", " ip address 10.0.0.2 255.255.255.252", " no shutdown"]))}
${dev(2, "Switch", "2960-24TT", "SW1", 300, 250, cfg(["hostname Switch", "interface FastEthernet0/2", " switchport mode access"]))}
${dev(3, "Pc", "PC-PT", "PC-A", 200, 400, `<MODULE><SLOT><MODULE><PORT><TYPE>eCopperFastEthernet</TYPE><IP></IP><SUBNET></SUBNET><PORT_DHCP_ENABLE>true</PORT_DHCP_ENABLE></PORT></MODULE></SLOT></MODULE>`)}
${dev(4, "Server", "Server-PT", "WEB", 450, 400, `<MODULE><SLOT><MODULE><PORT><TYPE>eCopperFastEthernet</TYPE><IP>192.168.2.10</IP><SUBNET>255.255.255.0</SUBNET><PORT_DHCP_ENABLE>false</PORT_DHCP_ENABLE></PORT></MODULE></SLOT></MODULE><GATEWAY>192.168.2.1</GATEWAY><DNS_CLIENT><SERVER_IP>192.168.2.10</SERVER_IP></DNS_CLIENT>`)}
${dev(5, "Cloud", "Cloud-PT", "ISP Cloud", 800, 100)}
</DEVICES><LINKS>
${link(0, "FastEthernet0/0", 2, "FastEthernet0/1", "eStraightThrough")}
${link(2, "FastEthernet0/2", 3, "FastEthernet0", "eStraightThrough")}
${link(0, "FastEthernet0/1", 4, "FastEthernet0", "eCrossOver")}
${link(0, "Serial0/1/0", 1, "Serial0/1/0", "eSerialDCE")}
${link(1, "FastEthernet0/0", 5, "Ethernet6", "eStraightThrough")}
</LINKS></NETWORK></PACKETTRACER5>`;

describe("Packet Tracer import", () => {
  it("brings over devices, positions, cabling, IOS configs and host settings", async () => {
    const { project, report } = await importPacketTracer(await encodePacketTracer(SAMPLE), "Campus.pkt");
    expect(project.name).toBe("Campus");
    expect(report.sourceVersion).toBe("8.2.2.0400");
    expect(report.devices).toBe(5);
    expect(report.links).toBe(4);
    expect(report.skippedDevices).toEqual(["ISP Cloud (Cloud-PT)"]);
    expect(report.skippedLinks).toHaveLength(1);
    expect(report.unsupportedCommands.map((c) => c.command)).toContain("crypto isakmp policy 10");

    const { net } = loadProject(JSON.parse(JSON.stringify(project)));
    const byName = (n: string) => [...net.devices.values()].find((d) => d.hostname === n)!;
    const hq = byName("HQ") as Router;
    // FastEthernet0/0 on the 1841 lands on the first Gigabit port; the serial link keeps HQ as DCE.
    const conf = runningConfig(hq);
    expect(conf).toMatch(/interface GigabitEthernet0\/0\n ip address 192.168.1.1 255.255.255.0/);
    expect(conf).toMatch(/interface Serial0\/0\/0\n ip address 10.0.0.1 255.255.255.252/);
    expect(byName("SW1")).toBeTruthy(); // default "Switch" hostname replaced with the Packet Tracer name
    const web = byName("WEB") as Host;
    expect(web.ipConfig).toMatchObject({ mode: "static", ip: "192.168.2.10", gateway: "192.168.2.1", dns: "192.168.2.10" });
    expect((byName("PC-A") as Host).ipConfig.mode).toBe("dhcp");
    const hqDev = project.devices.find((d) => d.id === hq.id)!;
    const pcDev = project.devices.find((d) => d.id === byName("PC-A").id)!;
    expect(pcDev.y - hqDev.y).toBe(300);

    // The imported network works: the PC gets a lease from HQ and reaches the server through it.
    net.advance(45000);
    expect((byName("PC-A") as Host).active.ip).toMatch(/^192\.168\.1\./);
  });
});
