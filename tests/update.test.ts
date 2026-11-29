import { describe, expect, it } from "vitest";
import { checkDue, nextCheckIn, compareVersions, DAY } from "../src/update/schedule";
import { migrate, readLocalStorage, restoreLocalStorage, type Migration } from "../src/update/migrate";

class MemStorage implements Storage {
  private m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

describe("update checks", () => {
  const now = 1_800_000_000_000;
  it("checks daily by default, when opened after more than a day", () => {
    expect(checkDue(now, null, "daily", true)).toBe(true);
    expect(checkDue(now, now - DAY + 1000, "daily", true)).toBe(false);
    expect(checkDue(now, now - DAY - 1, "daily", true)).toBe(true);
    expect(checkDue(now, now - 3 * DAY, "weekly", true)).toBe(false);
    expect(checkDue(now, now - 8 * DAY, "weekly", true)).toBe(true);
  });
  it("never checks when turned off or manual", () => {
    expect(checkDue(now, null, "daily", false)).toBe(false);
    expect(checkDue(now, null, "manual", true)).toBe(false);
    expect(nextCheckIn(now, null, "manual", true)).toBeNull();
  });
  it("checks again if the clock went backwards", () => {
    expect(checkDue(now, now + DAY, "daily", true)).toBe(true);
  });
  it("adds jitter so not every copy checks at once", () => {
    const due = [0, 0.5, 0.999].map((r) => nextCheckIn(now, null, "daily", true, () => r)!);
    expect(due[0]).toBe(5000);
    expect(due[2]).toBeLessThanOrEqual(120_000);
    expect(new Set(due).size).toBe(3);
    const later = nextCheckIn(now, now - DAY / 2, "daily", true, () => 0.5)!;
    expect(later).toBeGreaterThan(DAY / 2);
    expect(later).toBeLessThan(DAY / 2 + 60 * 60 * 1000);
  });
  it("compares versions, with pre-releases before releases", () => {
    expect(compareVersions("0.2.0", "0.1.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0", "1.0.0-beta.2")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0-beta.10", "1.0.0-beta.2")).toBeGreaterThan(0);
    expect(compareVersions("v1.2.3", "1.2.3")).toBe(0);
  });
});

describe("migrations", () => {
  it("runs only the migrations between two versions, oldest first", async () => {
    const ran: string[] = [];
    const list: Migration[] = ["0.2.0", "0.3.0", "0.4.0"].map((to) => ({ to, run: () => void ran.push(to) }));
    expect(await migrate(new MemStorage(), "0.2.0", "0.3.5", list)).toEqual(["0.3.0"]);
    expect(await migrate(new MemStorage(), null, "0.4.0", list)).toEqual(["0.2.0", "0.3.0", "0.4.0"]);
    expect(ran).toEqual(["0.3.0", "0.2.0", "0.3.0", "0.4.0"]);
  });
  it("adds update settings without touching existing preferences", async () => {
    const s = new MemStorage();
    s.setItem("openpacketlab.prefs", JSON.stringify({ appearance: "dark" }));
    await migrate(s, null, "0.1.0");
    await migrate(s, null, "0.1.0"); // safe twice
    const p = JSON.parse(s.getItem("openpacketlab.prefs")!);
    expect(p.appearance).toBe("dark");
    expect(p.updates).toMatchObject({ auto: true, interval: "daily", channel: "stable" });
  });
  it("snapshots and restores the app's storage exactly", () => {
    const s = new MemStorage();
    s.setItem("openpacketlab.prefs", "{}");
    s.setItem("openpacketlab.backups.destinations", "[1]");
    s.setItem("other-app", "keep");
    const snap = readLocalStorage(s);
    expect(Object.keys(snap)).toEqual(["openpacketlab.prefs", "openpacketlab.backups.destinations"]);
    s.setItem("openpacketlab.prefs", "broken");
    s.setItem("openpacketlab.new", "x");
    restoreLocalStorage(s, snap);
    expect(readLocalStorage(s)).toEqual(snap);
    expect(s.getItem("other-app")).toBe("keep");
  });
});
