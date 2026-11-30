import type { Retention, Schedule } from "./types";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

function parseAt(at = "02:00"): [number, number] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(at.trim());
  if (!m) return [2, 0];
  return [Math.min(23, Number(m[1])), Math.min(59, Number(m[2]))];
}

/** Most recent scheduled moment at or before `now` (local time), or null for manual/onSave. */
export function lastSlot(s: Schedule, now: number): number | null {
  if (s.mode === "manual" || s.mode === "onSave") return null;
  if (s.mode === "interval") return null;
  if (s.mode === "cron") return cronPrev(s.cron ?? "", now);
  if (s.mode === "monthly") return monthlyAt(s, now, -1);
  const [h, m] = parseAt(s.at);
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  let t = d.getTime();
  const days = s.mode === "weekly" ? (s.days?.length ? s.days : [1]) : [0, 1, 2, 3, 4, 5, 6];
  for (let i = 0; i < 8; i++) {
    if (t <= now && days.includes(new Date(t).getDay())) return t;
    const prev = new Date(t);
    prev.setDate(prev.getDate() - 1);
    prev.setHours(h, m, 0, 0);
    t = prev.getTime();
  }
  return null;
}

/** Next time the schedule wants to run after `lastRun`, or null when it never runs on its own. */
export function nextRun(s: Schedule, lastRun: number | null, now: number): number | null {
  if (s.mode === "manual" || s.mode === "onSave") return null;
  if (s.mode === "interval") {
    const every = Math.max(1, s.every ?? 60) * MIN;
    return lastRun == null ? now : lastRun + every;
  }
  if (s.mode === "cron" || s.mode === "monthly") {
    const slot = lastSlot(s, now);
    if (slot != null && (lastRun == null || lastRun < slot)) return slot;
    return s.mode === "cron" ? cronNext(s.cron ?? "", now) : monthlyAt(s, now, 1);
  }
  const [h, m] = parseAt(s.at);
  const days = s.mode === "weekly" ? (s.days?.length ? s.days : [1]) : [0, 1, 2, 3, 4, 5, 6];
  // A missed slot (app was closed) runs as soon as possible.
  const slot = lastSlot(s, now);
  if (slot != null && (lastRun == null || lastRun < slot)) return slot;
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  for (let i = 0; i < 9; i++) {
    const t = d.getTime();
    if (t > now && days.includes(d.getDay())) return t;
    d.setDate(d.getDate() + 1);
    d.setHours(h, m, 0, 0);
  }
  return now + DAY;
}

export function isDue(s: Schedule, lastRun: number | null, now: number): boolean {
  const n = nextRun(s, lastRun, now);
  return n != null && n <= now;
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function describeSchedule(s: Schedule): string {
  switch (s.mode) {
    case "manual":
      return "Only when you click Back Up Now";
    case "onSave":
      return "Every time you save";
    case "interval": {
      const e = s.every ?? 60;
      if (e % 1440 === 0) return e === 1440 ? "Every day" : `Every ${e / 1440} days`;
      if (e % 60 === 0) return e === 60 ? "Every hour" : `Every ${e / 60} hours`;
      return `Every ${e} minutes`;
    }
    case "daily":
      return `Daily at ${s.at ?? "02:00"}`;
    case "weekly": {
      const days = (s.days?.length ? s.days : [1]).slice().sort();
      return `${days.map((d) => DAY_NAMES[d]).join(", ")} at ${s.at ?? "02:00"}`;
    }
    case "monthly": {
      const d = s.day ?? 1;
      return d === -1 ? `Last day of each month at ${s.at ?? "02:00"}` : `Day ${d} of each month at ${s.at ?? "02:00"}`;
    }
    case "cron":
      return cronError(s.cron ?? "") ? "Invalid cron schedule" : `Cron: ${s.cron}`;
  }
}

// ------------------------------------------------------------------- monthly

/** The monthly slot this month, or the one before (dir -1, at or before now) / after (dir 1). */
function monthlyAt(s: Schedule, now: number, dir: -1 | 1): number {
  const [h, m] = parseAt(s.at);
  const at = (y: number, mo: number) => {
    const last = new Date(y, mo + 1, 0).getDate();
    const day = s.day === -1 ? last : Math.min(Math.max(1, s.day ?? 1), last);
    return new Date(y, mo, day, h, m, 0, 0).getTime();
  };
  const d = new Date(now);
  let y = d.getFullYear();
  let mo = d.getMonth();
  let t = at(y, mo);
  if (dir === -1) {
    if (t > now) t = at(mo === 0 ? y - 1 : y, (mo + 11) % 12);
    return t;
  }
  if (t <= now) {
    mo++;
    if (mo === 12) (mo = 0), y++;
    t = at(y, mo);
  }
  return t;
}

// ---------------------------------------------------------------------- cron

interface Cron {
  minute: Set<number>;
  hour: Set<number>;
  dom: Set<number>;
  month: Set<number>;
  dow: Set<number>;
  domAny: boolean;
  dowAny: boolean;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DOWS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MACROS: Record<string, string> = { "@hourly": "0 * * * *", "@daily": "0 0 * * *", "@midnight": "0 0 * * *", "@weekly": "0 0 * * 0", "@monthly": "0 0 1 * *", "@yearly": "0 0 1 1 *", "@annually": "0 0 1 1 *" };

function field(text: string, min: number, max: number, names?: string[]): Set<number> {
  const out = new Set<number>();
  const num = (t: string) => {
    const i = names?.indexOf(t.toLowerCase()) ?? -1;
    const n = i >= 0 ? i + (min === 1 ? 1 : 0) : Number(t);
    if (!Number.isInteger(n) || n < min || n > max + (names === DOWS ? 1 : 0)) throw new Error(`"${t}" is out of range ${min}-${max}`);
    return names === DOWS && n === 7 ? 0 : n;
  };
  for (const part of text.split(",")) {
    const [range, stepText] = part.split("/");
    const step = stepText === undefined ? 1 : Number(stepText);
    if (!Number.isInteger(step) || step < 1) throw new Error(`bad step in "${part}"`);
    let lo: number, hi: number;
    if (range === "*") [lo, hi] = [min, max];
    else if (range.includes("-")) {
      const [a, b] = range.split("-");
      [lo, hi] = [num(a), num(b)];
      if (names === DOWS && hi === 0) hi = 7;
    } else [lo, hi] = [num(range), stepText === undefined ? num(range) : max];
    if (lo > hi) throw new Error(`"${part}" goes backwards`);
    for (let v = lo; v <= hi; v += step) out.add(names === DOWS && v === 7 ? 0 : v);
  }
  return out;
}

export function parseCron(expr: string): Cron {
  const e = MACROS[expr.trim().toLowerCase()] ?? expr.trim();
  const parts = e.split(/\s+/);
  if (parts.length !== 5) throw new Error("A cron schedule has five fields: minute hour day month weekday");
  return {
    minute: field(parts[0], 0, 59),
    hour: field(parts[1], 0, 23),
    dom: field(parts[2], 1, 31),
    month: field(parts[3], 1, 12, MONTHS),
    dow: field(parts[4], 0, 6, DOWS),
    domAny: parts[2] === "*",
    dowAny: parts[4] === "*",
  };
}

/** A description of what's wrong with a cron expression, or null when it's fine. */
export function cronError(expr: string): string | null {
  try {
    parseCron(expr);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

function cronDayMatches(c: Cron, d: Date) {
  if (!c.month.has(d.getMonth() + 1)) return false;
  const dom = c.dom.has(d.getDate());
  const dow = c.dow.has(d.getDay());
  // Standard cron: when both day fields are restricted, either may match.
  if (c.domAny && c.dowAny) return true;
  if (c.domAny) return dow;
  if (c.dowAny) return dom;
  return dom || dow;
}

/** The first matching minute after `now`, within two years, or null. */
export function cronNext(expr: string, now: number): number | null {
  let c: Cron;
  try {
    c = parseCron(expr);
  } catch {
    return null;
  }
  const d = new Date(now);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  const limit = now + 2 * 366 * DAY;
  while (d.getTime() <= limit) {
    if (!cronDayMatches(c, d)) {
      d.setDate(d.getDate() + 1);
      d.setHours(0, 0, 0, 0);
      continue;
    }
    if (!c.hour.has(d.getHours())) {
      d.setHours(d.getHours() + 1, 0, 0, 0);
      continue;
    }
    if (!c.minute.has(d.getMinutes())) {
      d.setMinutes(d.getMinutes() + 1, 0, 0);
      continue;
    }
    return d.getTime();
  }
  return null;
}

/** The last matching minute at or before `now`, within 400 days, or null. */
export function cronPrev(expr: string, now: number): number | null {
  let c: Cron;
  try {
    c = parseCron(expr);
  } catch {
    return null;
  }
  const d = new Date(now);
  d.setSeconds(0, 0);
  const limit = now - 400 * DAY;
  while (d.getTime() >= limit) {
    if (!cronDayMatches(c, d)) {
      d.setHours(0, 0, 0, 0);
      d.setMinutes(-1);
      continue;
    }
    if (!c.hour.has(d.getHours())) {
      d.setMinutes(0, 0, 0);
      d.setMinutes(-1);
      continue;
    }
    if (!c.minute.has(d.getMinutes())) {
      d.setMinutes(d.getMinutes() - 1, 0, 0);
      continue;
    }
    return d.getTime();
  }
  return null;
}

/** Expands a path template like "{name}/{name}-{datetime}.opl". */
export function expandPath(template: string, vars: { name: string; id: string; time: number }): string {
  const d = new Date(vars.time);
  const p = (n: number) => String(n).padStart(2, "0");
  const date = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const time = `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const safe = vars.name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, "-").trim() || "Untitled";
  return template
    .replaceAll("{name}", safe)
    .replaceAll("{id}", vars.id)
    .replaceAll("{date}", date)
    .replaceAll("{time}", time)
    .replaceAll("{datetime}", `${date}_${time}`)
    .replace(/^\/+/, "")
    .replace(/\/{2,}/g, "/");
}

/** The folder part of a path and the file-name prefix that identifies backups of the same lab. */
export function retentionKey(path: string): { folder: string; file: string } {
  const i = path.lastIndexOf("/");
  return { folder: i < 0 ? "" : path.slice(0, i), file: i < 0 ? path : path.slice(i + 1) };
}

/** A test for the file names of one lab's backups made from a path template. */
export function backupMatcher(template: string, vars: { name: string; id: string }): (name: string) => boolean {
  const fileTpl = template.slice(template.lastIndexOf("/") + 1);
  // Turn the file template into a regex: lab tokens become literals, time tokens become wildcards.
  const safe = vars.name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, "-").trim() || "Untitled";
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(
    "^" +
      fileTpl
        .split(/(\{name\}|\{id\}|\{date\}|\{time\}|\{datetime\})/)
        .map((part) =>
          part === "{name}" ? esc(safe) : part === "{id}" ? esc(vars.id) : part === "{date}" ? "\\d{4}-\\d{2}-\\d{2}" : part === "{time}" ? "\\d{6}" : part === "{datetime}" ? "\\d{4}-\\d{2}-\\d{2}_\\d{6}" : esc(part),
        )
        .join("") +
      "$",
  );
  return (n) => re.test(n);
}

/** Files to delete so that only `keep` backups matching the template remain (newest by name). */
export function pruneList(names: string[], template: string, vars: { name: string; id: string }, keep: number): string[] {
  if (keep <= 0) return [];
  const mine = names.filter(backupMatcher(template, vars)).sort();
  return mine.slice(0, Math.max(0, mine.length - keep));
}

// ------------------------------------------------------------- GFS retention

/** The time a backup was made, from the {date}/{time}/{datetime} in its name. */
export function timeFromName(name: string): number | null {
  const m = /(\d{4})-(\d{2})-(\d{2})(?:_(\d{2})(\d{2})(\d{2}))?/.exec(name);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)).getTime();
}

function isoWeek(t: number): string {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const week1 = new Date(d.getFullYear(), 0, 4);
  const n = 1 + Math.round(((d.getTime() - week1.getTime()) / DAY - 3 + ((week1.getDay() + 6) % 7)) / 7);
  return `${d.getFullYear()}-W${n}`;
}

/**
 * Which backups to keep: the newest `keep`, plus the newest one of each of the last
 * `daily` days, `weekly` weeks, `monthly` months and `yearly` years. Everything else goes.
 * Backups whose names carry no date are only kept by `keep`.
 */
export function gfsDelete(names: string[], keep: number, r: Retention): string[] {
  const dated = names.map((n) => ({ n, t: timeFromName(n) })).sort((a, b) => (b.t ?? 0) - (a.t ?? 0) || (a.n < b.n ? 1 : -1));
  const kept = new Set<string>(dated.slice(0, Math.max(0, keep)).map((x) => x.n));
  const bucket = (count: number, key: (t: number) => string) => {
    if (count <= 0) return;
    const seen = new Set<string>();
    for (const x of dated) {
      if (x.t == null) continue;
      const k = key(x.t);
      if (seen.has(k)) continue;
      seen.add(k);
      kept.add(x.n);
      if (seen.size >= count) break;
    }
  };
  const ymd = (t: number) => new Date(t).toDateString();
  bucket(r.daily, ymd);
  bucket(r.weekly, isoWeek);
  bucket(r.monthly, (t) => `${new Date(t).getFullYear()}-${new Date(t).getMonth()}`);
  bucket(r.yearly, (t) => String(new Date(t).getFullYear()));
  return names.filter((n) => !kept.has(n));
}

/** Like pruneList, with grandfather-father-son retention when it's set. */
export function pruneWithRetention(names: string[], template: string, vars: { name: string; id: string }, keep: number, gfs?: Retention): string[] {
  const anyGfs = gfs && gfs.daily + gfs.weekly + gfs.monthly + gfs.yearly > 0;
  if (!anyGfs) return pruneList(names, template, vars, keep);
  // The files that belong to this lab: everything pruneList would consider.
  return gfsDelete(names.filter(backupMatcher(template, vars)), keep, gfs!);
}
