import { describe, expect, it } from "vitest";
import { BREAKPOINTS, SHAPES, classify } from "../src/ui/breakpoints";

describe("window shape → layout", () => {
  it("gives every named shape its own arrangement", () => {
    for (const s of SHAPES) expect(classify(s.width, s.height).shape, `${s.label} ${s.width}×${s.height}`).toBe(s.shape);
  });

  it("uses the phone layout for any narrow, tall window, whatever the device", () => {
    for (const [w, h] of [
      [390, 844], // phone in portrait
      [360, 740], // small Android phone
      [599, 900], // desktop window dragged narrow
      [500, 1000], // browser tab in split screen
      [320, 694], // tablet Slide Over
      [700, 1280], // tall, phone-shaped window under the wide width
    ]) {
      const l = classify(w, h);
      expect(l.shape, `${w}×${h}`).toBe("narrow-tall");
      expect(l.nav).toBe("bottom");
      expect(l.panels).toBe("sheet");
    }
  });

  it("puts medium windows on a side rail with one panel beside the canvas", () => {
    for (const [w, h] of [
      [600, 800],
      [744, 1133], // iPad mini portrait
      [834, 1194], // iPad Pro 11 portrait
      [673, 841], // foldable unfolded
    ]) {
      const l = classify(w, h);
      expect(l.shape, `${w}×${h}`).toBe("medium");
      expect(l.nav).toBe("rail");
      expect(l.panels).toBe("single");
    }
  });

  it("keeps the full layout on wide and very wide windows", () => {
    expect(classify(1024, 768)).toMatchObject({ shape: "wide", nav: "toolbar", panels: "both", width: "expanded" });
    expect(classify(1440, 900)).toMatchObject({ shape: "wide", width: "large" });
    expect(classify(2560, 1440)).toMatchObject({ shape: "very-wide", nav: "toolbar", width: "extra" });
    expect(classify(3840, 1600)).toMatchObject({ shape: "very-wide" });
  });

  it("moves navigation to the side on short windows, and folds extras on very short ones", () => {
    expect(classify(844, 390)).toMatchObject({ shape: "short-wide", nav: "rail", height: "short", panels: "single" });
    expect(classify(740, 360)).toMatchObject({ shape: "short-wide", panels: "single" });
    expect(classify(1280, 450)).toMatchObject({ shape: "short-wide", nav: "rail", panels: "both" });
    expect(classify(1280, 340)).toMatchObject({ shape: "very-short", height: "very-short", panels: "both" });
    expect(classify(1024, 330)).toMatchObject({ shape: "very-short", panels: "single" });
    expect(classify(600, 300)).toMatchObject({ shape: "very-short" });
  });

  it("switches exactly at the named breakpoints", () => {
    const b = BREAKPOINTS;
    expect(classify(b.medium - 1, 1000).shape).toBe("narrow-tall");
    expect(classify(b.medium, 900).shape).toBe("medium");
    expect(classify(b.wide - 1, 900).shape).toBe("medium");
    expect(classify(b.wide, 900).shape).toBe("wide");
    expect(classify(b.veryWide - 1, 900).shape).toBe("wide");
    expect(classify(b.veryWide, 900).shape).toBe("very-wide");
    expect(classify(1000, b.short).shape).toBe("wide");
    expect(classify(1000, b.short - 1).shape).toBe("short-wide");
    expect(classify(1000, b.veryShort).shape).toBe("short-wide");
    expect(classify(1000, b.veryShort - 1).shape).toBe("very-short");
  });

  it("has a layout for every size from tiny to huge", () => {
    for (let w = 200; w <= 4000; w += 97)
      for (let h = 200; h <= 2400; h += 89) {
        const l = classify(w, h);
        expect(["narrow-tall", "medium", "wide", "very-wide", "short-wide", "very-short"]).toContain(l.shape);
        // Side panels only where they fit next to a usable canvas.
        if (l.panels === "both") expect(w).toBeGreaterThanOrEqual(BREAKPOINTS.wide);
      }
  });
});
