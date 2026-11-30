// In-app updates: one store for the UI, with a backend per platform.
//
//   desktop  the Rust updater (src-tauri/src/update.rs): self-update, package-manager commands,
//            Flatpak portal, or a hand-off to the store / a terminal
//   web/PWA  the service worker downloads the new version in the background; "Reload" applies it
//   server   the Docker server reports newer images and can update itself if allowed
//
// Checks are automatic (daily by default, with jitter) and send nothing but a plain request.

import { isTauri } from "../ui/platform";
import { prefs, savePrefs } from "../ui/prefs.svelte";
import { nextCheckIn, compareVersions, type UpdatePrefs } from "./schedule";
import { takeSnapshot, runStartupMigrations, type Snapshot } from "./migrate";

export type Method = "updater" | "replace" | "command" | "portal" | "handoff" | "apk" | "reload" | "server" | "store" | "none";

export interface InstallInfo {
  kind: string;
  method: Method;
  label: string;
  command: string | null;
  /** Store page or deep link for hand-off and store updates. */
  url?: string | null;
  version: string;
  keys: boolean;
}

export interface Available {
  version: string;
  current: string;
  notes: string;
  date: string | null;
  tag: string;
}

export interface Verification {
  status: "official" | "mismatch" | "store" | "unsigned-build" | "unknown" | "https";
  detail: string;
  fingerprint: string | null;
}


interface Backend {
  info(): Promise<InstallInfo>;
  check(channel: string): Promise<Available | null>;
  /** Downloads and verifies the update. `older` reinstalls a previous version. */
  download(a: Available, progress: (done: number, total: number | null) => void, older?: boolean): Promise<void>;
  install(): Promise<void>;
  runCommand?(line: (s: string) => void): Promise<number>;
  handoff?(): Promise<void>;
  restart?(): Promise<void>;
  verify(): Promise<Verification>;
  saveSnapshot(s: Snapshot): Promise<void>;
  loadSnapshot(from: string): Promise<Snapshot | null>;
  previous?(): Promise<Available | null>;
}

const REPO = "Lin8x/OpenPacketLab";
const ALTSTORE_SOURCE = "https://raw.githubusercontent.com/Lin8x/OpenPacketLab/main/packaging/altstore/source.json";
const VERSION = __APP_VERSION__;

// ---------------------------------------------------------------------------------------------
// Desktop (Tauri)

async function desktopBackend(): Promise<Backend> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  return {
    info: () => invoke<InstallInfo>("update_install_info"),
    check: (channel) => invoke<Available | null>("update_check", { channel }),
    async download(a, progress, older) {
      const un = await listen<{ downloaded: number; total: number | null }>("update-progress", (e) => progress(e.payload.downloaded, e.payload.total));
      try {
        await invoke("update_download", { tag: a.tag, allowOlder: !!older });
      } finally {
        un();
      }
    },
    install: () => invoke("update_install"),
    async runCommand(line) {
      const un = await listen<{ line: string }>("update-output", (e) => line(e.payload.line));
      try {
        return await invoke<number>("update_run_command");
      } finally {
        un();
      }
    },
    async handoff() {
      const info = await invoke<InstallInfo>("update_install_info");
      if (info.url) {
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        const fallback: Record<string, string> = {
          snap: "https://snapcraft.io/openpacketlab",
          "ios-sideload": "altstore://source?url=" + encodeURIComponent(ALTSTORE_SOURCE),
          obtainium: "https://github.com/Lin8x/OpenPacketLab/releases/latest",
        };
        await openUrl(info.url).catch(() => (fallback[info.kind] ? openUrl(fallback[info.kind]) : Promise.reject(new Error(`Couldn't open ${info.url}`))));
      } else {
        await invoke("update_open_terminal");
      }
    },
    restart: () => invoke("update_restart"),
    verify: () => invoke<Verification>("update_verify_self"),
    async saveSnapshot(s) {
      await invoke("update_snapshot_save", { version: VERSION, data: JSON.stringify(s) });
    },
    async loadSnapshot(from) {
      const s = await invoke<string | null>("update_snapshot_load", { version: from });
      return s ? (JSON.parse(s) as Snapshot) : null;
    },
    async previous() {
      const r = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`);
      const list = (await r.json()) as { tag_name: string; draft: boolean; prerelease: boolean; body: string; published_at: string }[];
      const older = list.filter((x) => !x.draft && !x.prerelease && compareVersions(x.tag_name, VERSION) < 0);
      const p = older[0];
      return p ? { version: p.tag_name.replace(/^v/, ""), current: VERSION, notes: p.body ?? "", date: p.published_at, tag: p.tag_name } : null;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Web and PWA (service worker). A self-hosted server adds /api/server/update (see server/).

interface VersionFile {
  version: string;
  notes: string;
  date?: string;
}

const SNAP_KEY = "openpacketlab-update-snapshot";

function webBackend(): Backend {
  let waiting: ServiceWorker | null = null;
  let server: { image: string; latest: string | null; canUpdate: boolean; command: string } | null = null;

  const reg = () => (typeof navigator !== "undefined" && "serviceWorker" in navigator ? navigator.serviceWorker.getRegistration() : Promise.resolve(undefined));

  return {
    async info() {
      try {
        const r = await fetch("./api/server/update", { cache: "no-store" });
        if (r.ok) server = await r.json();
      } catch {
        server = null;
      }
      if (server)
        return { kind: "server", method: "server", label: "Self-hosted server (Docker)", command: server.command, version: VERSION, keys: true };
      const standalone = typeof matchMedia !== "undefined" && matchMedia("(display-mode: standalone)").matches;
      return { kind: standalone ? "pwa" : "web", method: "reload", label: standalone ? "Installed web app (PWA)" : "Web app", command: null, version: VERSION, keys: true };
    },
    async check() {
      const r = await reg();
      await r?.update().catch(() => undefined);
      const res = await fetch(`./version.json?t=${Date.now()}`, { cache: "no-store" });
      const v = (await res.json()) as VersionFile;
      if (server?.latest && compareVersions(server.latest, v.version) > 0) {
        return { version: server.latest, current: VERSION, notes: "A newer container image is available.", date: null, tag: `v${server.latest}` };
      }
      if (compareVersions(v.version, VERSION) <= 0) return null;
      return { version: v.version, current: VERSION, notes: v.notes, date: v.date ?? null, tag: `v${v.version}` };
    },
    async download(_a, progress) {
      if (server?.latest) return progress(1, 1);
      const r = await reg();
      // The service worker fetches the new files in the background; wait until it's ready.
      for (let i = 0; i < 120 && r && !r.waiting; i++) await new Promise((ok) => setTimeout(ok, 500));
      waiting = r?.waiting ?? null;
      progress(1, 1);
    },
    async install() {
      if (server?.latest) {
        if (!server.canUpdate) throw new Error(`Run this on the server: ${server.command}`);
        // Only the server's admin may update it: send this device's sync token for this server.
        const { sync } = await import("../sync/client.svelte");
        const mine = sync.saved && sync.saved.server === location.origin ? sync.saved : null;
        if (!mine?.admin) throw new Error(`Sign in to sync on this server as its admin to update from here, or run: ${server.command}`);
        const r = await fetch("./api/server/update", { method: "POST", headers: { authorization: `Bearer ${mine.token}` } });
        if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `The server answered ${r.status}`);
        // The server restarts; reload once it's back.
        for (let i = 0; i < 120; i++) {
          await new Promise((ok) => setTimeout(ok, 2000));
          if (await fetch("./readyz").then((x) => x.ok).catch(() => false)) break;
        }
        location.reload();
        return;
      }
      if (waiting) {
        navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
        waiting.postMessage({ type: "skip-waiting" });
      } else {
        location.reload();
      }
    },
    async verify() {
      return {
        status: "https",
        detail: `Served over ${location.protocol === "https:" ? "HTTPS" : "HTTP"} by ${location.host || "this device"}. To check a self-hosted copy, verify OpenPacketLab-web.zip or the container image (see docs/verify.md).`,
        fingerprint: null,
      };
    },
    async saveSnapshot(s) {
      try {
        localStorage.setItem(SNAP_KEY, JSON.stringify(s));
      } catch {
        /* too large for local storage: IndexedDB data stays in place anyway */
      }
    },
    async loadSnapshot() {
      const s = localStorage.getItem(SNAP_KEY);
      return s ? (JSON.parse(s) as Snapshot) : null;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The store

type Status = "idle" | "checking" | "up-to-date" | "available" | "downloading" | "ready" | "installing" | "running" | "done" | "error";

class Updater {
  info = $state<InstallInfo | null>(null);
  status = $state<Status>("idle");
  available = $state<Available | null>(null);
  progress = $state<{ done: number; total: number | null } | null>(null);
  output = $state<string[]>([]);
  error = $state<string | null>(null);
  verification = $state<Verification | null>(null);
  migrated = $state<{ from: string | null; ran: string[]; rolledBack?: string } | null>(null);
  private backend: Backend | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Lets the UI ask the user to save an open lab before installing. */
  beforeInstall: () => Promise<boolean> = async () => true;

  get settings(): UpdatePrefs {
    return prefs.updates;
  }

  async start() {
    this.backend = isTauri ? await desktopBackend() : webBackend();
    const b = this.backend;
    this.migrated = await runStartupMigrations(VERSION, (from) => b.loadSnapshot(from));
    this.info = await b.info().catch(() => null);
    this.schedule();
    b.verify().then((v) => (this.verification = v)).catch(() => undefined);
  }

  /** Plans the next automatic check. */
  schedule() {
    if (this.timer) clearTimeout(this.timer);
    const s = this.settings;
    const wait = nextCheckIn(Date.now(), s.lastCheck, s.interval, s.auto && this.info?.method !== "none");
    if (wait === null) return;
    // Browsers cap timers at about 24.8 days; re-plan if it's further out.
    this.timer = setTimeout(() => this.automatic(), Math.min(wait, 2 ** 31 - 1));
  }

  /** Runs a due check now (mobile background wake-ups). */
  async runDue() {
    const s = this.settings;
    if (s.auto && s.interval !== "manual" && (!s.lastCheck || Date.now() - s.lastCheck > 12 * 3600_000)) await this.automatic();
  }

  private async automatic() {
    await this.check(true);
    if (this.available && this.settings.mode === "download" && ["updater", "replace", "reload", "apk"].includes(this.info?.method ?? "")) await this.download();
    this.schedule();
  }

  async check(quiet = false) {
    if (!this.backend) return;
    this.status = "checking";
    this.error = null;
    try {
      this.available = await this.backend.check(this.settings.channel);
      this.status = this.available ? "available" : "up-to-date";
    } catch (e) {
      this.status = quiet ? "idle" : "error";
      this.error = String(e);
    } finally {
      this.settings.lastCheck = Date.now();
      savePrefs();
    }
  }

  async download(older?: Available) {
    const a = older ?? this.available;
    if (!this.backend || !a) return;
    this.status = "downloading";
    this.progress = { done: 0, total: null };
    try {
      await this.backend.download(a, (done, total) => (this.progress = { done, total }), !!older);
      if (older) this.available = older;
      this.status = "ready";
    } catch (e) {
      this.status = "error";
      this.error = String(e);
    }
  }

  /** Backs up the app's data, then installs and restarts (or runs the package manager). */
  async updateNow() {
    if (!this.backend || !this.info) return;
    if (!(await this.beforeInstall())) return;
    this.error = null;
    try {
      await this.backend.saveSnapshot(await takeSnapshot(VERSION));
      const m = this.info.method;
      if (m === "command" || m === "portal") {
        this.status = "running";
        this.output = [];
        const code = await this.backend.runCommand!((l) => (this.output = [...this.output.slice(-400), l]));
        if (code !== 0) throw new Error(`The update command exited with code ${code}. Your data was not changed.`);
        this.status = "done";
        return;
      }
      if (m === "handoff" || m === "store") {
        await this.backend.handoff!();
        this.status = "idle";
        return;
      }
      if (this.status !== "ready") await this.download();
      if (this.status !== "ready") return;
      this.status = "installing";
      await this.backend.install();
    } catch (e) {
      this.status = "error";
      this.error = String(e);
    }
  }

  async restart() {
    await this.backend?.restart?.();
  }

  async reinstallPrevious() {
    const p = await this.backend?.previous?.();
    if (!p) {
      this.error = "No earlier version found.";
      return;
    }
    await this.download(p);
    if (this.status === "ready") await this.updateNow();
  }

  get canReinstallPrevious() {
    return !!this.backend?.previous && ["updater", "replace", "apk"].includes(this.info?.method ?? "");
  }
}

export const updater = new Updater();
