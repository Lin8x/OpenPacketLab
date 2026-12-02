// Structured logs with levels, kept in memory (the newest 500) for "Copy diagnostics".
// Nothing is written to disk or sent anywhere. Set the level with localStorage
// "openpacketlab.logLevel" (debug, info, warn, error) or ?log=debug in the address.

export type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface Entry {
  t: string;
  level: Level;
  msg: string;
  [k: string]: unknown;
}

const buffer: Entry[] = [];

function threshold(): Level {
  const q = typeof location !== "undefined" ? new URLSearchParams(location.search).get("log") : null;
  const s = q ?? (typeof localStorage !== "undefined" ? localStorage.getItem("openpacketlab.logLevel") : null);
  return s && s in ORDER ? (s as Level) : "info";
}
let min = threshold();

/** Removes anything that looks like a secret, address or path before it is kept. */
export function scrub(v: unknown): unknown {
  if (typeof v === "string")
    return v
      .replace(/\b(\d{1,3}\.){3}\d{1,3}\b/g, "<ip>")
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "<email>")
      .replace(/\bbearer\s+[^\s"']+/gi, "Bearer <redacted>")
      .replace(/(token|secret|password|passphrase|key|authorization)(["'=:\s]+)[^\s"'&]+/gi, "$1$2<redacted>")
      .replace(/https?:\/\/[^\s"']+/g, (u) => u.replace(/\/\/[^/]+/, "//<host>").split("?")[0])
      .replace(/([A-Za-z]:\\|\/)(Users|home)[\\/][^\\/\s]+/g, "$1$2/<user>");
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /secret|token|password|passphrase|key|salt|nonce/i.test(k) ? "<redacted>" : scrub(x)]));
  return v;
}

export function log(level: Level, msg: string, fields: Record<string, unknown> = {}) {
  if (ORDER[level] < ORDER[min]) return;
  const e = { t: new Date().toISOString(), level, msg: scrub(msg) as string, ...(scrub(fields) as object) };
  buffer.push(e);
  if (buffer.length > 500) buffer.shift();
  (level === "error" ? console.error : level === "warn" ? console.warn : console.debug)(JSON.stringify(e));
}

export const logger = {
  debug: (m: string, f?: Record<string, unknown>) => log("debug", m, f),
  info: (m: string, f?: Record<string, unknown>) => log("info", m, f),
  warn: (m: string, f?: Record<string, unknown>) => log("warn", m, f),
  error: (m: string, f?: Record<string, unknown>) => log("error", m, f),
  setLevel(l: Level) {
    min = l;
  },
  entries: () => [...buffer],
};
