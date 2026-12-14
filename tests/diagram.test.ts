import { describe, expect, it } from "vitest";
import { SAMPLES } from "../src/ui/samples";
import { loadProject } from "../src/engine/project";
import { diagramModel, diagramSvg, diagramBody, shortIf, DEFAULT_OPTIONS } from "../src/ui/diagram";
import { withDpi, crc32, fitScale } from "../src/ui/png";

function sample(id: string) {
  const s = SAMPLES.find((x) => x.id === id)!;
  const { net, project } = loadProject(JSON.parse(JSON.stringify(s.build())));
  net.advance(40000);
  return diagramModel(net, project.notes ?? [], project.name);
}

describe("diagram export", () => {
  it("shortens interface names the way the CLI writes them", () => {
    expect(shortIf("GigabitEthernet0/0")).toBe("Gi0/0");
    expect(shortIf("GigabitEthernet0/0.10")).toBe("Gi0/0.10");
    expect(shortIf("Loopback0")).toBe("Lo0");
    expect(shortIf("Vlan10")).toBe("Vlan10");
  });

  it("reads router interface and host addresses from the lab", () => {
    const m = sample("two-lans");
    const routed = m.links.flatMap((l) => [l.a, l.b]).filter((e) => e.addr);
    expect(routed.length).toBeGreaterThan(0);
    expect(m.devices.some((d) => d.address)).toBe(true);
  });

  for (const s of SAMPLES.slice(0, 12)) {
    it(`${s.id} renders a well-formed SVG with every device`, () => {
      const m = sample(s.id);
      const r = diagramSvg(m, DEFAULT_OPTIONS, new Date("2026-01-01"));
      expect(r.width).toBeGreaterThan(0);
      expect(r.height).toBeGreaterThan(0);
      expect(r.svg.startsWith("<?xml")).toBe(true);
      for (const d of m.devices) expect(r.svg).toContain(`>${d.hostname.replace(/&/g, "&amp;")}<`);
      // Balanced tags: every opened element is closed.
      const opens = (r.svg.match(/<(?![/?!])[a-zA-Z]+[^>]*[^/]>/g) ?? []).length;
      const closes = (r.svg.match(/<\/[a-zA-Z]+>/g) ?? []).length;
      expect(opens).toBe(closes);
    });
  }

  it("escapes names and leaves labels out when asked", () => {
    const m = sample("first");
    m.devices[0].hostname = `R<1>&"x"`;
    const body = diagramBody(m, { ...DEFAULT_OPTIONS, portLabels: false, addresses: false });
    expect(body).toContain("R&lt;1&gt;&amp;&quot;x&quot;");
    expect(body).not.toMatch(/\d+\.\d+\.\d+\.\d+\/\d+/);
  });

  it("can leave the background transparent", () => {
    const m = sample("first");
    expect(diagramSvg(m, { ...DEFAULT_OPTIONS, background: null }).svg).not.toContain('<rect width="100%"');
    expect(diagramSvg(m, DEFAULT_OPTIONS).svg).toContain('<rect width="100%"');
  });
});

describe("png helpers", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("writes a pHYs chunk after IHDR", () => {
    // 1x1 transparent PNG.
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const out = withDpi(png, 192);
    expect(out.length).toBe(png.length + 21);
    const type = String.fromCharCode(...out.subarray(33 + 4, 33 + 8));
    expect(type).toBe("pHYs");
    const ppm = new DataView(out.buffer).getUint32(33 + 8);
    expect(ppm).toBe(Math.round(192 / 0.0254));
    // Applying twice replaces rather than duplicates.
    expect(withDpi(out, 96).length).toBe(out.length);
  });

  it("reduces the scale when the image would be too large", () => {
    expect(fitScale(1000, 800, 4, 120_000_000)).toBe(4);
    expect(fitScale(3000, 2000, 4, 16_777_216)).toBeLessThan(4);
    expect(fitScale(20000, 100, 2)).toBeLessThan(1);
  });
});
