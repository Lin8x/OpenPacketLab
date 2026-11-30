import { beforeAll, describe, expect, it, vi } from "vitest";
import { archiveName, isArchive, isEncrypted, pack, unpack, PasswordNeeded } from "../src/backup/archive";
import { cronError, cronNext, cronPrev, gfsDelete, isDue, nextRun, pruneWithRetention, describeSchedule } from "../src/backup/schedule";
import type { Provider } from "../src/backup/types";

const at = (s: string) => new Date(s).getTime();
const lab = JSON.stringify({ format: "openpacketlab", version: 1, name: "Café lab ☕", created: "2026-01-01T00:00:00Z", modified: "2026-01-01T00:00:00Z", devices: Array.from({ length: 40 }, (_, i) => ({ id: `R${i}`, kind: "router", x: i, y: 0, powered: true, config: { hostname: `R${i}` } })), links: [], notes: [] });

describe("backup files", () => {
  it("leaves plain backups as plain labs", async () => {
    expect(await pack(lab, { compress: false })).toBe(lab);
    expect(await unpack(lab)).toBe(lab);
    expect(archiveName("L/L_2026.opl", { compress: false })).toBe("L/L_2026.opl");
  });

  it("compresses and restores exactly", async () => {
    const z = await pack(lab, { compress: true });
    expect(isArchive(z) && !isEncrypted(z)).toBe(true);
    expect(z.length).toBeLessThan(lab.length / 2);
    expect(await unpack(z)).toBe(lab);
    expect(archiveName("L/L_2026.opl", { compress: true })).toBe("L/L_2026.oplbackup");
  });

  it("encrypts with a password, and refuses a wrong one or a changed file", async () => {
    const e = await pack(lab, { compress: true, password: "correct horse battery" });
    expect(isEncrypted(e)).toBe(true);
    expect(e).not.toContain("Café");
    await expect(unpack(e)).rejects.toBeInstanceOf(PasswordNeeded);
    await expect(unpack(e, "wrong password")).rejects.toThrow(/Wrong password/);
    expect(await unpack(e, "correct horse battery")).toBe(lab);

    const env = JSON.parse(e);
    const tampered = JSON.stringify({ ...env, compression: "none" }); // the header is authenticated
    await expect(unpack(tampered, "correct horse battery")).rejects.toThrow(/Wrong password|changed/);
    const flipped = { ...env, data: (env.data[0] === "A" ? "B" : "A") + env.data.slice(1) };
    await expect(unpack(JSON.stringify(flipped), "correct horse battery")).rejects.toThrow();
  }, 30_000);

  it("notices a damaged compressed backup and a newer format", async () => {
    const env = JSON.parse(await pack(lab, { compress: true }));
    await expect(unpack(JSON.stringify({ ...env, sha256: "0".repeat(64) }))).rejects.toThrow(/damaged/);
    await expect(unpack(JSON.stringify({ ...env, version: 99 }))).rejects.toThrow(/newer/);
  });
});

describe("cron and monthly schedules", () => {
  it("parses and finds the next and previous run", () => {
    expect(cronError("0 2 * * *")).toBeNull();
    expect(cronError("61 * * * *")).toMatch(/range/);
    expect(cronError("* * *")).toMatch(/five fields/);
    // 2026-03-02 is a Monday.
    expect(cronNext("30 1 * * 1-5", at("2026-03-06T02:00:00"))).toBe(at("2026-03-09T01:30:00")); // Fri after -> Mon
    expect(cronNext("*/15 * * * *", at("2026-03-02T10:07:30"))).toBe(at("2026-03-02T10:15:00"));
    expect(cronNext("0 0 1 jan *", at("2026-03-02T10:00:00"))).toBe(at("2027-01-01T00:00:00"));
    expect(cronNext("@weekly", at("2026-03-02T10:00:00"))).toBe(at("2026-03-08T00:00:00"));
    expect(cronPrev("0 3 * * sun", at("2026-03-04T12:00:00"))).toBe(at("2026-03-01T03:00:00"));
    expect(cronNext("0 0 31 2 *", at("2026-03-02T10:00:00"))).toBeNull(); // never
  });

  it("catches up a missed cron run, then waits", () => {
    const s = { mode: "cron" as const, cron: "0 2 * * *" };
    expect(isDue(s, at("2026-03-01T02:00:10"), at("2026-03-02T09:00:00"))).toBe(true);
    expect(nextRun(s, at("2026-03-02T09:00:10"), at("2026-03-02T12:00:00"))).toBe(at("2026-03-03T02:00:00"));
    expect(describeSchedule(s)).toBe("Cron: 0 2 * * *");
  });

  it("monthly, including the last day of a short month", () => {
    const s = { mode: "monthly" as const, day: -1, at: "23:00" };
    expect(nextRun(s, at("2026-01-31T23:00:05"), at("2026-02-10T12:00:00"))).toBe(at("2026-02-28T23:00:00"));
    expect(isDue({ mode: "monthly", day: 15, at: "02:00" }, at("2026-02-15T02:00:05"), at("2026-03-15T08:00:00"))).toBe(true);
    expect(isDue({ mode: "monthly", day: 15, at: "02:00" }, at("2026-03-15T08:00:05"), at("2026-03-20T08:00:00"))).toBe(false);
  });
});

describe("grandfather-father-son retention", () => {
  // Hourly backups for 400 days.
  const names: string[] = [];
  for (let t = at("2025-02-01T00:00:00"); t < at("2026-03-08T00:00:00"); t += 3_600_000) {
    const d = new Date(t);
    const p = (n: number) => String(n).padStart(2, "0");
    names.push(`Lab_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}0000.oplbackup`);
  }

  it("keeps the latest N plus one per day, week, month and year", () => {
    const gone = new Set(gfsDelete(names, 24, { daily: 7, weekly: 4, monthly: 12, yearly: 2 }));
    const kept = names.filter((n) => !gone.has(n)).sort();
    expect(kept.length).toBeLessThanOrEqual(24 + 7 + 4 + 12 + 2);
    expect(kept.length).toBeGreaterThan(24 + 7);
    expect(kept.at(-1)).toBe(names.at(-1)); // the newest stays
    expect(kept).toContain("Lab_2025-12-31_230000.oplbackup"); // newest of 2025 (yearly)
    expect(kept.some((n) => n.startsWith("Lab_2025-04"))).toBe(true); // a month 11 months back
    expect(kept.some((n) => n.startsWith("Lab_2025-02"))).toBe(false); // older than 12 months, not a year's newest
  });

  it("only touches this lab's files", () => {
    const files = ["Lab_2026-03-01_020000.oplbackup", "Lab_2026-03-02_020000.oplbackup", "Other_2026-03-01_020000.oplbackup", "notes.txt"];
    const del = pruneWithRetention(files, "{name}_{datetime}.oplbackup", { name: "Lab", id: "x" }, 1, { daily: 0, weekly: 0, monthly: 0, yearly: 0 });
    expect(del).toEqual(["Lab_2026-03-01_020000.oplbackup"]);
  });
});

describe("a backup run", () => {
  const files = new Map<string, string>();
  const memory: Provider = {
    put: async (p, d) => void files.set(p, d),
    get: async (p) => files.get(p) ?? "",
    list: async (folder) => [...files.keys()].filter((k) => k.startsWith(folder + "/")).map((k) => ({ name: k.slice(folder.length + 1) })),
    remove: async (p) => void files.delete(p),
    test: async () => "ok",
  };
  beforeAll(() => {
    const ls = new Map<string, string>();
    (globalThis as Record<string, unknown>).localStorage = { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => ls.set(k, v), removeItem: (k: string) => ls.delete(k) };
    vi.doMock("../src/backup/kinds", async (orig) => ({ ...(await orig<object>()), providerFor: async () => memory }));
  });

  it("encrypts, checks, reads back, thins out old ones and restores", async () => {
    const { backupManager: bm } = await import("../src/backup/manager.svelte");
    const { secrets } = await import("../src/backup/env");
    const d = bm.create("webdav");
    d.encrypt = true;
    d.keep = 2;
    d.path = "{name}/{name}_{datetime}.opl";
    bm.save(d);
    bm.start({ current: () => ({ id: "L1", name: "Lab", data: lab }), all: async () => [] });
    bm.stop();

    let r = await bm.run(d.id);
    expect(r!.ok).toBe(false);
    expect(r!.message).toMatch(/no password/);

    await secrets.set(d.id, "archivePassword", "a long password");
    for (let i = 0; i < 3; i++) {
      r = await bm.run(d.id);
      expect(r!.ok, r!.message).toBe(true);
      await new Promise((ok) => setTimeout(ok, 1100)); // distinct {datetime}
    }
    expect(r!.message).toMatch(/read back and checked/);
    const stored = [...files.keys()];
    expect(stored.length).toBe(2);
    expect(stored.every((k) => k.startsWith("Lab/Lab_") && k.endsWith(".oplbackup"))).toBe(true);
    expect(await bm.checkLatest(d.id, { id: "L1", name: "Lab" })).toMatch(/restores: “Café lab ☕”, 40 devices/);
  }, 60_000);
});
