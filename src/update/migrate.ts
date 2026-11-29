// Data snapshots and migrations around updates.
//
// Before an update is installed, the app writes a snapshot of everything it keeps in the browser
// storage (settings, local backups, the sync outbox). After the new version starts, it runs the
// migrations for every version in between. If one fails, the snapshot is put back, so nothing
// is lost and the user can reinstall the previous version.

import { compareVersions } from "./schedule";

export const STORE_PREFIX = "openpacketlab.";
const LAST_VERSION = "openpacketlab.lastVersion";

export interface Snapshot {
  format: "openpacketlab-snapshot";
  version: 1;
  appVersion: string;
  time: number;
  localStorage: Record<string, string>;
  indexedDB: Record<string, Record<string, unknown[]>>;
}

export interface Migration {
  /** The version that introduced the change. Runs when updating from an older version. */
  to: string;
  run(storage: Storage): void | Promise<void>;
}


/**
 * Migrations, oldest first. Each must be safe to run twice. Add one whenever stored settings or
 * data change shape; never edit a released one.
 */
export const MIGRATIONS: Migration[] = [
  {
    // 0.1.0: update settings get their defaults (keeps every existing preference).
    to: "0.1.0",
    run(storage) {
      const raw = storage.getItem("openpacketlab.prefs");
      if (!raw) return;
      const p = JSON.parse(raw);
      p.updates ??= { auto: true, interval: "daily", mode: "notify", channel: "stable" };
      storage.setItem("openpacketlab.prefs", JSON.stringify(p));
    },
  },
];

/** Runs the migrations needed to go from `from` to `to`. */
export async function migrate(storage: Storage, from: string | null, to: string, list = MIGRATIONS): Promise<string[]> {
  const ran: string[] = [];
  for (const m of list) {
    const needed = (!from || compareVersions(m.to, from) > 0) && compareVersions(m.to, to) <= 0;
    if (!needed) continue;
    await m.run(storage);
    ran.push(m.to);
  }
  return ran;
}

export function readLocalStorage(storage: Storage): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k?.startsWith(STORE_PREFIX)) out[k] = storage.getItem(k) ?? "";
  }
  return out;
}

export function restoreLocalStorage(storage: Storage, data: Record<string, string>) {
  for (const k of Object.keys(readLocalStorage(storage))) if (!(k in data)) storage.removeItem(k);
  for (const [k, v] of Object.entries(data)) storage.setItem(k, v);
}

async function dumpIndexedDB(): Promise<Snapshot["indexedDB"]> {
  if (typeof indexedDB === "undefined" || !indexedDB.databases) return {};
  const out: Snapshot["indexedDB"] = {};
  for (const info of await indexedDB.databases()) {
    if (!info.name?.startsWith("openpacketlab")) continue;
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const r = indexedDB.open(info.name!);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    out[info.name] = {};
    for (const store of Array.from(db.objectStoreNames)) {
      out[info.name][store] = await new Promise((res, rej) => {
        const r = db.transaction(store).objectStore(store).getAll();
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    }
    db.close();
  }
  return out;
}

async function restoreIndexedDB(data: Snapshot["indexedDB"]) {
  for (const [name, stores] of Object.entries(data)) {
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const r = indexedDB.open(name);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    for (const [store, rows] of Object.entries(stores)) {
      if (!db.objectStoreNames.contains(store)) continue;
      await new Promise<void>((res, rej) => {
        const t = db.transaction(store, "readwrite");
        const s = t.objectStore(store);
        s.clear();
        for (const row of rows) s.put(row);
        t.oncomplete = () => res();
        t.onerror = () => rej(t.error);
      });
    }
    db.close();
  }
}

export async function takeSnapshot(appVersion: string): Promise<Snapshot> {
  return {
    format: "openpacketlab-snapshot",
    version: 1,
    appVersion,
    time: Date.now(),
    localStorage: readLocalStorage(localStorage),
    indexedDB: await dumpIndexedDB(),
  };
}

export async function restoreSnapshot(s: Snapshot) {
  restoreLocalStorage(localStorage, s.localStorage);
  await restoreIndexedDB(s.indexedDB);
}

/**
 * Runs on every start. Returns what happened so the UI can tell the user.
 * `loadSnapshot` returns the snapshot saved before updating from a version, if any.
 */
export async function runStartupMigrations(
  current: string,
  loadSnapshot: (from: string) => Promise<Snapshot | null>,
): Promise<{ from: string | null; ran: string[]; rolledBack?: string }> {
  const from = localStorage.getItem(LAST_VERSION);
  if (from === current) return { from, ran: [] };
  try {
    const ran = await migrate(localStorage, from, current);
    localStorage.setItem(LAST_VERSION, current);
    return { from, ran };
  } catch (e) {
    const snap = from ? await loadSnapshot(from).catch(() => null) : null;
    if (snap) await restoreSnapshot(snap);
    return { from, ran: [], rolledBack: `${(e as Error).message}${snap ? "" : " (no snapshot was found)"}` };
  }
}
