// When to check for updates. Pure functions, so they can be tested without timers.

export type CheckInterval = "daily" | "weekly" | "manual";

export interface UpdatePrefs {
  auto: boolean;
  interval: CheckInterval;
  mode: "notify" | "download";
  channel: "stable" | "beta";
  lastCheck: number | null;
}

export const UPDATE_DEFAULTS: UpdatePrefs = { auto: true, interval: "daily", mode: "notify", channel: "stable", lastCheck: null };

export const DAY = 24 * 60 * 60 * 1000;
const PERIOD: Record<CheckInterval, number> = { daily: DAY, weekly: 7 * DAY, manual: Infinity };

/** Whether an automatic check is due. */
export function checkDue(now: number, lastCheck: number | null, interval: CheckInterval, enabled: boolean): boolean {
  if (!enabled || interval === "manual") return false;
  if (!lastCheck || lastCheck > now) return true; // never checked, or the clock went backwards
  return now - lastCheck >= PERIOD[interval];
}

/**
 * Milliseconds until the next automatic check, with random jitter so that not every copy checks
 * at the same moment. A due check waits 5 to 120 seconds after start so it doesn't slow startup.
 */
export function nextCheckIn(now: number, lastCheck: number | null, interval: CheckInterval, enabled: boolean, random = Math.random): number | null {
  if (!enabled || interval === "manual") return null;
  if (checkDue(now, lastCheck, interval, enabled)) return 5_000 + Math.floor(random() * 115_000);
  const jitter = Math.floor(random() * 60 * 60 * 1000); // up to an hour
  return Math.max(5_000, (lastCheck ?? now) + PERIOD[interval] - now + jitter);
}

/** Compares two semantic versions. Returns >0 if a is newer. Pre-releases sort before releases. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core, pre = ""] = v.replace(/^v/, "").split("-", 2);
    return { nums: core.split(".").map((n) => Number(n) || 0), pre };
  };
  const x = parse(a), y = parse(b);
  for (let i = 0; i < 3; i++) if ((x.nums[i] ?? 0) !== (y.nums[i] ?? 0)) return (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre.localeCompare(y.pre, undefined, { numeric: true });
}
