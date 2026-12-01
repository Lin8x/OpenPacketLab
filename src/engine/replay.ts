// Deterministic rebuilds for the simulation timeline.
//
// The scheduler holds closures, so a running network cannot be copied. To go
// back in time we rebuild the network from its saved configuration, let it
// settle (spanning tree, routing, DHCP) and then replay the recorded steps
// and inputs. Everything that would otherwise differ between two runs (the
// random source, MAC allocation, frame and IP id counters) comes from a
// Determinism context, so the same seed and inputs always produce the same
// frames and a replay matches what the user saw.

import { withMacState, type MacState } from "./addr";
import type { Device, Network } from "./network";
import { getPacketCounters, setPacketCounters, type PacketCounters } from "./packets";
import { loadProject } from "./project";

/** Simulated time a rebuilt network runs before the timeline starts. */
export const SETTLE_MS = 120_000;

/** Small, fast seeded PRNG (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Holds every source of variation for one timeline. */
export class Determinism {
  private rand: () => number;
  private macs: MacState = { counter: 1, used: new Set() };
  private counters: PacketCounters = { uid: 1, ipId: 1 };
  private depth = 0;

  constructor(public readonly seed: number) {
    this.rand = seededRandom(seed);
  }

  /** True while engine code runs inside run(). */
  get active() {
    return this.depth > 0;
  }

  /** Runs `fn` with this context's random source, MACs and counters. */
  run<T>(fn: () => T): T {
    if (this.depth) return fn();
    const origRandom = Math.random;
    const origCounters = getPacketCounters();
    Math.random = this.rand;
    setPacketCounters(this.counters);
    this.depth++;
    try {
      return withMacState(this.macs, fn);
    } finally {
      this.depth--;
      this.counters = getPacketCounters();
      setPacketCounters(origCounters);
      Math.random = origRandom;
    }
  }
}

export interface SettledNetwork {
  net: Network;
  /** Clock of the settled network: where the timeline starts. */
  time: number;
}

/**
 * Builds a network from a project file and runs it quietly until it has
 * settled, finishing at `at` (or at `settle` if `at` is earlier). Call it
 * inside Determinism.run() for the result to be reproducible.
 */
export function buildSettled(project: unknown, at: number, prepare?: (d: Device) => void, settle = SETTLE_MS): SettledNetwork {
  const time = Math.max(at, settle);
  const { net } = loadProject(project, { time: time - settle, prepare });
  // A broadcast storm never settles; stop after a fixed amount of work.
  net.runUntil(time, 200_000);
  return { net, time: net.time };
}
