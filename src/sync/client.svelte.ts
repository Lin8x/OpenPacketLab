// Sync in the app: signing in to a server, syncing the open lab and the list of synced labs,
// and showing conflicts. Everything works offline; changes wait in the outbox until the server
// is reachable again.

import { SyncEngine } from "./engine";
import { AuthError, IdbStore, Server, normalizeServer, type LinkedDevice, type ServerInfo } from "./http";
import type { Conflict } from "./ops";
import type { ProjectFile } from "../engine/project";
import { logger } from "../ui/log";

const KEY = "openpacketlab.sync";
const NODE_KEY = "openpacketlab.syncNode";
const EVERY_MS = 60_000;

interface Saved {
  server: string;
  token: string;
  device: string;
  user: string;
  admin: boolean;
}

export interface SyncedLab {
  id: string;
  name: string;
  modified: string;
  devices: number;
}

/** How the open lab is read and replaced (provided by the app, so this module stays testable). */
export interface Host {
  current(): { id: string; project: ProjectFile } | null;
  replace(id: string, project: ProjectFile): void;
  notify(text: string): void;
}

function node(): string {
  let n = localStorage.getItem(NODE_KEY);
  if (!n) {
    n = crypto.randomUUID().slice(0, 8);
    localStorage.setItem(NODE_KEY, n);
  }
  return n;
}

export function defaultDeviceName(): string {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Device";
  const app = "__TAURI_INTERNALS__" in globalThis ? "app" : "browser";
  return `${os} ${app}`;
}

class SyncClient {
  saved = $state<Saved | null>(null);
  status = $state<"off" | "idle" | "syncing" | "offline" | "error">("off");
  error = $state<string | null>(null);
  lastSync = $state<number | null>(null);
  pending = $state(0);
  conflicts = $state<Conflict[]>([]);
  labs = $state<SyncedLab[]>([]);

  private engine: SyncEngine | null = null;
  private store: IdbStore | null = null;
  private host: Host | null = null;
  private lastCommitted = "";
  private timer: ReturnType<typeof setInterval> | null = null;
  private running: Promise<void> | null = null;
  private wired = false;

  get connected() {
    return this.saved !== null;
  }

  async start(host: Host) {
    this.host = host;
    try {
      this.saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    } catch {
      this.saved = null;
    }
    if (!this.saved) return;
    await this.open();
    void this.syncNow();
    let ticks = 0;
    // Every 5 s: record local edits; push them soon after, and pull every minute.
    this.timer ??= setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      ticks++;
      const n = await this.commit().catch(() => 0);
      if (n || ticks * 5000 >= EVERY_MS) {
        ticks = 0;
        void this.syncNow();
      }
    }, 5000);
    if (!this.wired) {
      this.wired = true;
      addEventListener("online", () => void this.syncNow());
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") void this.commit().then(() => this.syncNow());
        else void this.syncNow();
      });
    }
  }

  private async open() {
    if (!this.saved) return;
    const s = this.saved;
    this.store = new IdbStore(`openpacketlab-sync:${s.server}:${s.user}`);
    const server = new Server(s.server, s.token);
    this.engine = await SyncEngine.open(this.store, server.transport(), node());
    this.status = "idle";
    await this.refresh();
  }

  private api() {
    if (!this.saved) throw new Error("Not signed in.");
    return new Server(this.saved.server, this.saved.token);
  }

  /** What a server offers, to show the right sign-in options. */
  async probe(url: string): Promise<ServerInfo> {
    const info = await new Server(normalizeServer(url)).info();
    if (info.name !== "OpenPacketLab") throw new Error("That isn't an OpenPacketLab server.");
    if (!info.sync) throw new Error("Sync is turned off on that server.");
    return info;
  }

  async signIn(how: "login" | "signup" | "sso", url: string, name: string, password: string, deviceName = defaultDeviceName()) {
    const server = new Server(normalizeServer(url));
    const s = how === "sso" ? await server.sso(deviceName) : how === "signup" ? await server.signup(name, password, deviceName) : await server.login(name, password, deviceName);
    this.saved = { server: server.url, token: s.token, device: s.device, user: s.user.name, admin: s.user.admin };
    localStorage.setItem(KEY, JSON.stringify(this.saved));
    this.lastCommitted = "";
    if (this.host) await this.start(this.host);
  }

  /** Signs this device out. Synced labs stay on the server; local labs aren't touched. */
  async signOut(forget = true) {
    if (this.saved) await this.api().logout().catch(() => {});
    await this.reset(forget);
  }

  private async reset(forget: boolean) {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (forget) await this.store?.destroy();
    this.engine = this.store = null;
    this.saved = null;
    localStorage.removeItem(KEY);
    this.status = "off";
    this.conflicts = [];
    this.labs = [];
    this.pending = 0;
  }

  /** Records the open lab's changes in the outbox. Cheap when nothing changed. */
  async commit() {
    const cur = this.host?.current();
    if (!this.engine || !cur || !cur.project.devices.length) return 0;
    const text = JSON.stringify(cur.project);
    if (text === this.lastCommitted) return 0;
    const n = await this.engine.commit(cur.id, cur.project);
    this.lastCommitted = text;
    if (n) await this.refresh();
    return n;
  }

  syncNow(): Promise<void> {
    this.running ??= this.run().finally(() => (this.running = null));
    return this.running;
  }

  private async run() {
    if (!this.engine) return;
    try {
      await this.commit();
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        this.status = "offline";
        return;
      }
      this.status = "syncing";
      const r = await this.engine.sync();
      this.lastSync = Date.now();
      this.status = "idle";
      this.error = null;
      const cur = this.host?.current();
      if (cur && r.changed.includes(cur.id)) {
        const merged = await this.engine.project(cur.id);
        if (merged && JSON.stringify(merged) !== JSON.stringify(cur.project)) {
          this.host!.replace(cur.id, merged);
          this.lastCommitted = JSON.stringify(this.host!.current()?.project ?? merged);
          this.host!.notify("Updated with changes from your other devices.");
        }
      }
      if (r.conflicts.length) this.host?.notify(`${r.conflicts.length} change${r.conflicts.length > 1 ? "s" : ""} clashed with another device. Open Settings > Sync to choose.`);
    } catch (e) {
      if (e instanceof AuthError) {
        this.host?.notify("This device was signed out of sync. Sign in again in Settings.");
        await this.reset(false);
        return;
      }
      this.status = /reach/.test(String(e)) ? "offline" : "error";
      this.error = e instanceof Error ? e.message : String(e);
      logger.warn("sync failed", { error: this.error });
    } finally {
      await this.refresh();
    }
  }

  private async refresh() {
    if (!this.engine) return;
    this.pending = (await this.engine.outbox()).length;
    this.conflicts = await this.engine.conflicts();
    const labs: SyncedLab[] = [];
    for (const id of await this.engine.labs()) {
      const p = await this.engine.project(id);
      if (p) labs.push({ id, name: p.name, modified: p.modified, devices: p.devices.length });
    }
    this.labs = labs.sort((a, b) => b.modified.localeCompare(a.modified));
  }

  project(id: string) {
    return this.engine?.project(id) ?? Promise.resolve(null);
  }

  async resolve(id: string, useOther: boolean) {
    await this.engine?.resolve(id, useOther);
    const c = this.conflicts.find((x) => x.id === id);
    const cur = this.host?.current();
    if (useOther && c && cur && c.lab === cur.id) {
      const merged = await this.engine!.project(cur.id);
      if (merged) {
        this.host!.replace(cur.id, merged);
        this.lastCommitted = JSON.stringify(this.host!.current()?.project ?? merged);
      }
    }
    await this.refresh();
    void this.syncNow();
  }

  devices(): Promise<LinkedDevice[]> {
    return this.api().devices();
  }

  async revoke(id: string) {
    await this.api().revoke(id);
    if (id === this.saved?.device) await this.reset(false);
  }

  renameDevice(id: string, name: string) {
    return this.api().rename(id, name);
  }
}

export const sync = new SyncClient();
