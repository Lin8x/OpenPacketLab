// Talking to an OpenPacketLab server (server/ in this repo, API in server/openapi.json).

import { httpFetch } from "../backup/env";
import type { Transport, SyncStore } from "./engine";
import type { Op } from "./ops";

export class AuthError extends Error {}

export interface ServerInfo {
  name: string;
  version: string;
  sync: boolean;
  signup: boolean;
  sso: boolean;
  api: number;
}

export interface Session {
  token: string;
  device: string;
  user: { id: number; name: string; admin: boolean };
}

export interface LinkedDevice {
  id: string;
  name: string;
  created: number;
  lastSeen: number;
  current: boolean;
}

/** "lab.example.com" -> "https://lab.example.com", without a trailing slash. */
export function normalizeServer(url: string): string {
  let u = url.trim();
  if (!u) return "";
  if (!/^https?:\/\//i.test(u)) u = (/^(localhost|127\.|\[::1\])/.test(u) ? "http://" : "https://") + u;
  return u.replace(/\/+$/, "");
}

async function gzip(text: string): Promise<BodyInit | null> {
  if (typeof CompressionStream === "undefined" || text.length < 2048) return null;
  try {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
    return await new Response(stream).arrayBuffer();
  } catch {
    return null;
  }
}

export class Server {
  constructor(
    readonly url: string,
    private token: string | null = null,
  ) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (this.token) headers.authorization = `Bearer ${this.token}`;
    let payload: BodyInit | undefined;
    if (body !== undefined) {
      const text = JSON.stringify(body);
      headers["content-type"] = "application/json";
      const z = await gzip(text);
      if (z) headers["content-encoding"] = "gzip";
      payload = z ?? text;
    }
    let res: Response;
    try {
      res = await httpFetch(this.url + path, { method, headers, body: payload, cache: "no-store" });
    } catch {
      throw new Error(`Can't reach ${this.url}. Check the address and your connection.`);
    }
    if (res.status === 204) return undefined as T;
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && this.token) throw new AuthError(data.error ?? "This device was signed out.");
    if (!res.ok) throw new Error(data.error ?? `The server answered ${res.status}.`);
    return data as T;
  }

  info() {
    return this.call<ServerInfo>("GET", "/api/v1/info");
  }
  signup(name: string, password: string, device: string) {
    return this.call<Session>("POST", "/api/v1/auth/signup", { name, password, device });
  }
  login(name: string, password: string, device: string) {
    return this.call<Session>("POST", "/api/v1/auth/login", { name, password, device });
  }
  sso(device: string) {
    return this.call<Session>("POST", "/api/v1/auth/sso", { device });
  }
  logout() {
    return this.call<void>("POST", "/api/v1/auth/logout");
  }
  async devices() {
    return (await this.call<{ devices: LinkedDevice[] }>("GET", "/api/v1/devices")).devices;
  }
  revoke(id: string) {
    return this.call<void>("DELETE", `/api/v1/devices/${encodeURIComponent(id)}`);
  }
  rename(id: string, name: string) {
    return this.call<void>("PATCH", `/api/v1/devices/${encodeURIComponent(id)}`, { name });
  }

  transport(): Transport {
    return {
      push: async (ops: Op[]) => {
        await this.call("POST", "/api/v1/sync/push", { ops });
      },
      pull: (since: number) => this.call<{ ops: Op[]; next: number }>("GET", `/api/v1/sync/pull?since=${since}&limit=500`),
    };
  }
}

/** A SyncStore in IndexedDB ("openpacketlab-sync"), one database per server account. */
export class IdbStore implements SyncStore {
  private db: Promise<IDBDatabase> | null = null;
  constructor(private name: string) {}

  private open() {
    this.db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(this.name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this.db;
  }

  async get<T>(key: string): Promise<T | undefined> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const r = db.transaction("kv").objectStore("kv").get(key);
      r.onsuccess = () => resolve(r.result as T | undefined);
      r.onerror = () => reject(r.error);
    });
  }

  async set(key: string, value: unknown): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const t = db.transaction("kv", "readwrite");
      t.objectStore("kv").put(value, key);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  }

  async destroy() {
    (await this.db)?.close();
    this.db = null;
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase(this.name);
      r.onsuccess = r.onerror = r.onblocked = () => resolve();
    });
  }
}
