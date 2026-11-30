// Two devices syncing through the real server binary (server/). Skipped when it isn't built:
//   cargo build --release --manifest-path server/Cargo.toml
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryStore, SyncEngine } from "../src/sync/engine";
import { Server } from "../src/sync/http";
import type { ProjectFile } from "../src/engine/project";

const BIN = ["server/target/release/openpacketlab-server", "server/target/debug/openpacketlab-server"].find(existsSync);
const PORT = 18000 + Math.floor(Math.random() * 1000);
const URL = `http://127.0.0.1:${PORT}`;
let proc: ChildProcess | null = null;
let dir = "";

const lab = (x: number, hostname: string, name = "Shared lab"): ProjectFile => ({
  format: "openpacketlab",
  version: 1,
  name,
  created: "2026-01-01T00:00:00Z",
  modified: "2026-01-01T00:00:00Z",
  devices: [{ id: "R1", kind: "router", x, y: 0, powered: true, config: { hostname } }] as never,
  links: [],
  notes: [],
});

describe.skipIf(!BIN)("sync through the server", () => {
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "opl-server-"));
    proc = spawn(BIN!, ["serve"], { env: { ...process.env, OPL_DATA: dir, OPL_PORT: String(PORT), OPL_LISTEN: `127.0.0.1:${PORT}`, OPL_UPDATE: "off", OPL_WEB_DIR: dir }, stdio: "ignore" });
    for (let i = 0; i < 50; i++) {
      if (await fetch(`${URL}/readyz`).then((r) => r.ok).catch(() => false)) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("the server didn't start");
  });
  afterAll(() => {
    proc?.kill();
    rmSync(dir, { recursive: true, force: true });
  });

  it("signs up, syncs two devices, keeps a clash and signs a device out", async () => {
    const anon = new Server(URL);
    expect((await anon.info()).signup).toBe(true);
    const a = await anon.signup("dana", "correct horse", "Laptop");
    expect(a.user.admin).toBe(true);
    const b = await anon.login("dana", "correct horse", "Phone");
    await expect(anon.signup("sam", "correct horse", "x")).rejects.toThrow(/closed/);

    const sa = new Server(URL, a.token);
    const sb = new Server(URL, b.token);
    const ea = new SyncEngine(new MemoryStore(), sa.transport(), "A");
    const eb = new SyncEngine(new MemoryStore(), sb.transport(), "B");

    await ea.commit("L1", lab(10, "Core"));
    await ea.sync();
    await eb.sync();
    expect((await eb.project("L1"))!.devices[0].x).toBe(10);

    // Both change the hostname before syncing: the later one wins, the other is kept.
    await ea.commit("L1", lab(10, "Edge"));
    await new Promise((r) => setTimeout(r, 5));
    await eb.commit("L1", lab(20, "Branch"));
    await ea.sync();
    await eb.sync();
    await ea.sync();
    const pa = (await ea.project("L1"))!;
    expect(pa).toEqual(await eb.project("L1"));
    expect(pa.devices[0].config).toEqual({ hostname: "Branch" });
    expect(pa.devices[0].x).toBe(20);
    const clashes = [...(await ea.conflicts()), ...(await eb.conflicts())];
    expect(clashes.map((c) => c.other)).toContainEqual({ hostname: "Edge" });

    // Lots of changes go in several requests (gzip-compressed) and come back in order.
    for (let i = 0; i < 30; i++) await ea.commit(`bulk${i}`, lab(i, `R${i}`, `Bulk ${i}`));
    expect((await ea.sync()).pushed).toBeGreaterThan(100);
    await eb.sync();
    expect((await eb.labs()).length).toBe(31);

    const list = await sa.devices();
    expect(list.map((d) => d.name).sort()).toEqual(["Laptop", "Phone"]);
    await sa.revoke(list.find((d) => d.name === "Phone")!.id);
    await expect(eb.sync()).rejects.toThrow(/signed out/);
  });
});
