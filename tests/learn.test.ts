import { describe, expect, it } from "vitest";
import { MODULES, LESSONS, ORDER, lessonText } from "../src/learn";
import type { Diagram } from "../src/learn/types";
import { SAMPLES } from "../src/ui/samples";

const all = MODULES.flatMap((m) => m.lessons);

describe("learn content", () => {
  it("has unique lesson ids", () => {
    expect(new Set(all.map((l) => l.id)).size).toBe(all.length);
    expect(LESSONS.size).toBe(all.length);
    expect(ORDER.length).toBe(all.length);
  });

  it("covers the core Network+ and CCNA topics", () => {
    for (const id of ["osi-model", "subnetting", "ipv6", "vlans", "stp", "ospf", "dhcp", "dns", "nat", "acls", "wireless-fundamentals", "ethernet-errors", "troubleshooting"]) {
      expect(LESSONS.has(id), id).toBe(true);
    }
  });

  it("links only to lessons that exist", () => {
    for (const l of all) for (const r of l.related ?? []) expect(LESSONS.has(r), `${l.id} → ${r}`).toBe(true);
  });

  it("links only to labs that exist, and every lab is linked from a lesson", () => {
    const ids = new Set(SAMPLES.map((s) => s.id));
    for (const l of all) for (const id of l.labs ?? []) expect(ids.has(id), `${l.id} → ${id}`).toBe(true);
    const linked = new Set(all.flatMap((l) => l.labs ?? []));
    for (const s of SAMPLES) expect(linked.has(s.id), s.id).toBe(true);
  });

  it("has a well-formed quiz in every lesson", () => {
    for (const l of all) {
      expect(l.quiz?.length ?? 0, l.id).toBeGreaterThanOrEqual(3);
      for (const q of l.quiz!) {
        expect(q.choices.length, `${l.id}: ${q.q}`).toBeGreaterThanOrEqual(3);
        expect(q.answer).toBeGreaterThanOrEqual(0);
        expect(q.answer).toBeLessThan(q.choices.length);
        expect(new Set(q.choices).size, `${l.id}: duplicate choices`).toBe(q.choices.length);
        expect(q.why.length).toBeGreaterThan(3);
      }
    }
  });

  it("has at least one diagram per lesson, and valid diagrams", () => {
    for (const l of all) {
      const diagrams = l.blocks.filter((b) => b.t === "diagram").map((b) => (b as { d: Diagram }).d);
      expect(diagrams.length, l.id).toBeGreaterThan(0);
      for (const d of diagrams) {
        if (d.kind === "topo") {
          const ids = new Set(d.nodes.map((n) => n.id));
          expect(ids.size, `${l.id}: duplicate node`).toBe(d.nodes.length);
          for (const k of d.links) {
            expect(ids.has(k.a), `${l.id}: ${k.a}`).toBe(true);
            expect(ids.has(k.b), `${l.id}: ${k.b}`).toBe(true);
          }
          for (const n of d.nodes) {
            expect(n.x).toBeGreaterThanOrEqual(0);
            expect(n.x).toBeLessThanOrEqual(100);
          }
        } else if (d.kind === "sequence") {
          for (const m of d.messages) {
            expect(m.from).toBeLessThan(d.actors.length);
            expect(m.to).toBeLessThan(d.actors.length);
          }
        } else if (d.kind === "bits") {
          expect(d.address).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
          expect(d.prefix).toBeGreaterThanOrEqual(0);
          expect(d.prefix).toBeLessThanOrEqual(32);
        } else if (d.kind === "spectrum") {
          expect(d.max).toBeGreaterThan(d.min);
          for (const b of d.bands) expect(b.to).toBeGreaterThanOrEqual(b.from);
        }
      }
    }
  });

  it("keeps table rows the same width as their header", () => {
    for (const l of all) for (const b of l.blocks) if (b.t === "table") for (const r of b.rows) expect(r.length, `${l.id}: ${r[0]}`).toBe(b.head.length);
  });

  it("indexes lesson text for search", () => {
    expect(lessonText(LESSONS.get("ethernet-errors")!)).toContain("giant");
    expect(lessonText(LESSONS.get("stp")!)).toContain("bpdu");
  });
});
