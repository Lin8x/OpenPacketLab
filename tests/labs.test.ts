import { describe, expect, it } from "vitest";
import { SAMPLES } from "../src/ui/samples";
import { loadProject } from "../src/engine/project";

describe("built-in labs", () => {
  it("have unique ids", () => {
    const ids = SAMPLES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  for (const s of SAMPLES) {
    it(`${s.id} builds and loads`, () => {
      const file = s.build();
      const { net } = loadProject(JSON.parse(JSON.stringify(file)));
      net.advance(40000);
      expect(net.devices.size).toBeGreaterThan(0);
    });
  }
});
