import { describe, expect, it } from "vitest";
import { MemoryStore, SyncEngine, type Transport } from "../src/sync/engine";
import { Clock, decode, MAX_DRIFT_MS } from "../src/sync/hlc";
import type { Op } from "../src/sync/ops";
import type { ProjectFile, DeviceRecord } from "../src/engine/project";

/** The same rules as the real server: ops stored once by ID, in arrival order, with a sequence. */
class FakeServer {
  log: Op[] = [];
  ids = new Set<string>();
  online = true;
  transport(): Transport {
    return {
      push: async (ops) => {
        if (!this.online) throw new Error("offline");
        for (const o of ops) if (!this.ids.has(o.id)) this.ids.add(o.id), this.log.push(o);
      },
      pull: async (since) => {
        if (!this.online) throw new Error("offline");
        const ops = this.log.slice(since, since + 3); // small pages to exercise paging
        return { ops, next: since + ops.length };
      },
    };
  }
}

const dev = (id: string, x = 0, cfg: Record<string, unknown> = {}): DeviceRecord => ({ id, kind: "router", x, y: 0, powered: true, config: cfg });
const lab = (devices: DeviceRecord[], name = "Lab"): ProjectFile => ({
  format: "openpacketlab",
  version: 1,
  name,
  created: "2026-01-01T00:00:00Z",
  modified: "2026-01-01T00:00:00Z",
  devices,
  links: [],
  notes: [],
});

let t = 1_800_000_000_000;
const tick = () => (t += 1000);

async function device(server: FakeServer, node: string, now: () => number = tick) {
  let n = 0;
  return new SyncEngine(new MemoryStore(), server.transport(), node, null, () => `${node}-${++n}`, now);
}

describe("hybrid logical clock", () => {
  it("is unique and ordered even when the wall clock stands still or goes back", () => {
    let now = 1000;
    const c = new Clock("a", null, () => now);
    const a = c.tick();
    const b = c.tick();
    now = 500;
    const d = c.tick();
    expect(a < b && b < d).toBe(true);
  });
  it("moves past remote clocks, but ignores ones far in the future", () => {
    const c = new Clock("a", null, () => 1000);
    c.receive(`${String(5000).padStart(15, "0")}-0003-b`);
    expect(decode(c.tick()).wall).toBe(5000);
    c.receive(`${String(1000 + MAX_DRIFT_MS * 2).padStart(15, "0")}-0000-c`);
    expect(decode(c.tick()).wall).toBe(5000);
  });
});

describe("sync", () => {
  it("merges two devices that edited different things offline", async () => {
    const s = new FakeServer();
    const a = await device(s, "A");
    const b = await device(s, "B");
    await a.commit("L", lab([dev("R1"), dev("R2")]));
    await a.sync();
    await b.sync();
    expect((await b.project("L"))!.devices.map((d) => d.id)).toEqual(["R1", "R2"]);

    s.online = false;
    await a.commit("L", lab([dev("R1", 100), dev("R2")])); // A moves R1
    await b.commit("L", lab([dev("R1"), dev("R2", 0, { hostname: "Core" })], "Renamed")); // B edits R2 and the name
    await expect(a.sync()).rejects.toThrow();
    s.online = true;
    await a.sync();
    await b.sync();
    await a.sync();
    const pa = (await a.project("L"))!;
    const pb = (await b.project("L"))!;
    expect(pa).toEqual(pb);
    expect(pa.name).toBe("Renamed");
    expect(pa.devices.find((d) => d.id === "R1")!.x).toBe(100);
    expect(pa.devices.find((d) => d.id === "R2")!.config).toEqual({ hostname: "Core" });
    expect(await a.conflicts()).toEqual([]);
  });

  it("keeps the losing value when both change the same field, and shows it as a conflict", async () => {
    const s = new FakeServer();
    const a = await device(s, "A");
    const b = await device(s, "B");
    await a.commit("L", lab([dev("R1", 0, { hostname: "R1" })]));
    await a.sync();
    await b.sync();
    await a.commit("L", lab([dev("R1", 0, { hostname: "Edge" })]));
    await b.commit("L", lab([dev("R1", 0, { hostname: "Core" })])); // later: wins
    await a.sync();
    await b.sync();
    await a.sync();
    expect((await a.project("L"))!.devices[0].config).toEqual({ hostname: "Core" });
    expect((await b.project("L"))!.devices[0].config).toEqual({ hostname: "Core" });
    const all = [...(await a.conflicts()), ...(await b.conflicts())];
    expect(all.length).toBe(1);
    expect(all[0]).toMatchObject({ field: "config", kept: { hostname: "Core" }, other: { hostname: "Edge" } });

    // The user picks the other value: it becomes a new edit that wins everywhere.
    const owner = (await a.conflicts()).length ? a : b;
    await owner.resolve(all[0].id, true);
    await owner.sync();
    await a.sync();
    await b.sync();
    expect((await a.project("L"))!.devices[0].config).toEqual({ hostname: "Edge" });
    expect((await b.project("L"))!.devices[0].config).toEqual({ hostname: "Edge" });
    expect(await owner.conflicts()).toEqual([]);
  });

  it("delete vs edit: a later edit brings the device back, a later delete removes it", async () => {
    const s = new FakeServer();
    const a = await device(s, "A");
    const b = await device(s, "B");
    await a.commit("L", lab([dev("R1"), dev("R2")]));
    await a.sync();
    await b.sync();
    await a.commit("L", lab([dev("R2")])); // A deletes R1 first
    await b.commit("L", lab([dev("R1", 50), dev("R2")])); // B edits R1 after
    await a.sync();
    await b.sync();
    await a.sync();
    expect((await a.project("L"))!.devices.map((d) => [d.id, d.x])).toEqual([["R1", 50], ["R2", 0]]);
    expect(await a.project("L")).toEqual(await b.project("L"));

    await b.commit("L", lab([dev("R1", 60), dev("R2")])); // B edits again
    await a.commit("L", lab([dev("R2")])); // A deletes again, later
    await b.sync();
    await a.sync();
    await b.sync();
    expect((await a.project("L"))!.devices.map((d) => d.id)).toEqual(["R2"]);
    expect(await a.project("L")).toEqual(await b.project("L"));
  });

  it("handles clock skew: a device with a slow clock still gets its later edit applied", async () => {
    const s = new FakeServer();
    const a = await device(s, "A");
    const slow = await device(s, "B", () => (t += 1000) - 3_600_000); // an hour behind
    await a.commit("L", lab([dev("R1", 1)]));
    await a.sync();
    await slow.sync(); // receives A's clock and moves past it
    await slow.commit("L", lab([dev("R1", 2)]));
    await slow.sync();
    await a.sync();
    expect((await a.project("L"))!.devices[0].x).toBe(2);
  });

  it("ignores duplicate delivery", async () => {
    const s = new FakeServer();
    const a = await device(s, "A");
    const b = await device(s, "B");
    await a.commit("L", lab([dev("R1", 5)]));
    await a.sync();
    s.log.push(...s.log.map((o) => ({ ...o }))); // the network delivers everything twice
    await b.sync();
    await b.sync();
    expect((await b.project("L"))!.devices).toEqual([dev("R1", 5)]);
    expect(await b.conflicts()).toEqual([]);
  });

  it("survives a restart in the middle of a sync", async () => {
    const s = new FakeServer();
    const store = new MemoryStore();
    let n = 0;
    const flaky: Transport = {
      push: async (ops) => {
        await s.transport().push(ops);
        throw new Error("connection lost after the server stored the ops");
      },
      pull: (since) => s.transport().pull(since),
    };
    const a1 = new SyncEngine(store, flaky, "A", null, () => `A-${++n}`, tick);
    await a1.commit("L", lab([dev("R1"), dev("R2")]));
    await expect(a1.sync()).rejects.toThrow();
    expect((await a1.outbox()).length).toBeGreaterThan(0); // still queued

    // The app restarts with the same storage and syncs again: the server keeps one copy.
    const a2 = await SyncEngine.open(store, s.transport(), "A", tick);
    await a2.sync();
    expect(await a2.outbox()).toEqual([]);
    expect(s.log.length).toBe(new Set(s.log.map((o) => o.id)).size);
    const b = await device(s, "B");
    await b.sync();
    expect((await b.project("L"))!.devices.map((d) => d.id)).toEqual(["R1", "R2"]);
  });

  it("sends only what changed", async () => {
    const s = new FakeServer();
    const a = await device(s, "A");
    await a.commit("L", lab([dev("R1"), dev("R2"), dev("R3")]));
    await a.sync();
    const before = s.log.length;
    expect(await a.commit("L", lab([dev("R1"), dev("R2", 9), dev("R3")]))).toBe(1);
    expect(await a.commit("L", lab([dev("R1"), dev("R2", 9), dev("R3")]))).toBe(0);
    await a.sync();
    expect(s.log.length - before).toBe(1);
  });
});
