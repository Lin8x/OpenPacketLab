import { describe, expect, it } from "vitest";
import { SAMPLES } from "../src/ui/samples";
import { Determinism, buildSettled } from "../src/engine/replay";
import { Host } from "../src/engine/devices/host";
import type { Transmission } from "../src/engine/network";

/** Builds a lab, pings between the first two hosts that have addresses and records every frame. */
function run(file: unknown, seed: number, steps: number) {
  const det = new Determinism(seed);
  const log: string[] = [];
  det.run(() => {
    const { net } = buildSettled(file, 0);
    net.on((e) => {
      if (e.type === "tx") log.push(`${e.tx.time.toFixed(3)} ${e.tx.from}>${e.tx.to} ${e.tx.proto} ${e.tx.summary}`);
      if (e.type === "drop") log.push(`${e.drop.time.toFixed(3)} drop ${e.drop.device} ${e.drop.reason}`);
    });
    const hosts = [...net.devices.values()].filter((d): d is Host => d instanceof Host && !!d.active.ip);
    if (hosts.length >= 2) hosts[0].stack.sendEcho(hosts[hosts.length - 1].active.ip, { timeout: 4000 }, () => {});
    for (let i = 0; i < steps; i++) net.step((tx: Transmission) => tx.proto !== "STP");
  });
  return log;
}

describe("simulation replay", () => {
  for (const s of SAMPLES) {
    it(`${s.id} replays identically`, () => {
      const file = JSON.parse(JSON.stringify(s.build()));
      const a = run(file, 1234, 12);
      const b = run(file, 1234, 12);
      expect(b).toEqual(a);
    });
  }

  it("leaves the global random source alone", () => {
    const det = new Determinism(7);
    const orig = Math.random;
    det.run(() => expect(Math.random).not.toBe(orig));
    expect(Math.random).toBe(orig);
  });
});
