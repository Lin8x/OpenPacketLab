// Runs backups to every configured destination on its own schedule.
import type { Destination, DestinationKind, RunRecord } from "./types";
import { backupMatcher, isDue, expandPath, nextRun, pruneWithRetention, retentionKey } from "./schedule";
import { archiveName, pack, unpack, KeySession, type ArchiveOptions } from "./archive";
import { validateProject } from "../engine/project";
import { kindInfo, providerFor } from "./kinds";
import { secrets } from "./env";

export interface LabPayload {
  id: string;
  name: string;
  data: string;
}

export interface BackupSources {
  current(): LabPayload | null;
  all(): Promise<LabPayload[]>;
}

const DEST_KEY = "openpacketlab.backupDestinations";
const HIST_KEY = "openpacketlab.backupHistory";
const STATE_KEY = "openpacketlab.backupState";
const HISTORY_MAX = 300;

interface DestState {
  lastRun: number | null; // last attempt
  lastSuccess: number | null;
  lastHash: string | null;
  failures: number;
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function saveJson(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage full or unavailable */
  }
}

async function hash(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s.replace(/"modified":"[^"]*"/, "")));
  return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Throws unless the backup file turns back into exactly the lab, and the lab loads. */
async function checkRestores(file: string, lab: string, o: ArchiveOptions) {
  const back = await unpack(file, o.password, o.keys);
  if (back !== lab) throw new Error("The backup didn't match the lab after packing it, so it wasn't sent.");
  validateProject(JSON.parse(back));
}

class BackupManager {
  destinations = $state<Destination[]>(typeof localStorage === "undefined" ? [] : loadJson(DEST_KEY, []));
  history = $state<RunRecord[]>(typeof localStorage === "undefined" ? [] : loadJson(HIST_KEY, []));
  states = $state<Record<string, DestState>>(typeof localStorage === "undefined" ? {} : loadJson(STATE_KEY, {}));
  running = $state<Record<string, boolean>>({});
  private sources: BackupSources | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  onResult: ((d: Destination, r: RunRecord) => void) | null = null;

  start(sources: BackupSources) {
    this.sources = sources;
    this.stop();
    this.timer = setInterval(() => this.tick(), 30_000);
    setTimeout(() => this.tick(), 5_000); // catch up on missed slots shortly after launch
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private persist() {
    saveJson(DEST_KEY, this.destinations);
    saveJson(STATE_KEY, this.states);
  }

  state(id: string): DestState {
    return this.states[id] ?? { lastRun: null, lastSuccess: null, lastHash: null, failures: 0 };
  }

  next(d: Destination): number | null {
    if (!d.enabled) return null;
    const s = this.state(d.id);
    const n = nextRun(d.schedule, s.lastRun, Date.now());
    // After failures, back off: 5, 10, 20 ... up to 60 minutes.
    if (n != null && s.failures > 0 && s.lastRun) return Math.max(n, s.lastRun + Math.min(60, 5 * 2 ** (s.failures - 1)) * 60_000);
    return n;
  }

  create(kind: DestinationKind): Destination {
    const info = kindInfo(kind);
    const settings: Record<string, string> = {};
    for (const f of info.fields) if (!f.secret && f.default) settings[f.key] = f.default;
    const sameKind = this.destinations.filter((d) => d.kind === kind).length;
    return {
      id: "dst_" + Math.random().toString(36).slice(2, 10),
      name: info.label + (sameKind ? ` ${sameKind + 1}` : ""),
      kind,
      enabled: true,
      schedule: { mode: "daily", at: "02:00" },
      scope: "current",
      path: "{name}/{name}_{datetime}.opl",
      keep: 30,
      skipUnchanged: true,
      compress: true,
      encrypt: true, // on by default from 0.1.5; the switch in Protection turns it off
      verify: true,
      settings,
      created: Date.now(),
    };
  }

  save(d: Destination) {
    const i = this.destinations.findIndex((x) => x.id === d.id);
    const copy = $state.snapshot(d) as Destination;
    if (i < 0) this.destinations = [...this.destinations, copy];
    else this.destinations = this.destinations.map((x) => (x.id === d.id ? copy : x));
    this.persist();
  }

  async remove(id: string) {
    this.destinations = this.destinations.filter((d) => d.id !== id);
    delete this.states[id];
    this.history = this.history.filter((h) => h.destination !== id);
    saveJson(HIST_KEY, this.history);
    this.persist();
    await secrets.removeAll(id);
  }

  setEnabled(id: string, on: boolean) {
    const d = this.destinations.find((x) => x.id === id);
    if (!d) return;
    this.save({ ...d, enabled: on });
  }

  private record(r: RunRecord) {
    this.history = [r, ...this.history].slice(0, HISTORY_MAX);
    saveJson(HIST_KEY, this.history);
  }

  historyFor(id: string) {
    return this.history.filter((h) => h.destination === id);
  }

  /** Called every 30 seconds while the app is open. */
  async tick() {
    const now = Date.now();
    for (const d of this.destinations) {
      if (!d.enabled || this.running[d.id]) continue;
      const due = this.next(d);
      if (due != null && due <= now && isDue(d.schedule, this.state(d.id).lastRun, now)) await this.run(d.id, "schedule");
    }
  }

  /** Called after the user saves a project. */
  async onSaved() {
    for (const d of this.destinations) if (d.enabled && d.schedule.mode === "onSave") await this.run(d.id, "save");
  }

  async test(d: Destination): Promise<{ ok: boolean; message: string }> {
    try {
      const p = await providerFor(d, {
        onFingerprint: (fp) => {
          d.settings = { ...d.settings, fingerprint: fp };
          if (this.destinations.some((x) => x.id === d.id)) this.save(d);
        },
      });
      return { ok: true, message: await p.test() };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  }

  async run(id: string, trigger: RunRecord["trigger"] = "manual"): Promise<RunRecord | null> {
    const d = this.destinations.find((x) => x.id === id);
    if (!d || !this.sources || this.running[id]) return null;
    this.running = { ...this.running, [id]: true };
    const st = { ...this.state(id) };
    const time = Date.now();
    let rec: RunRecord;
    let session: KeySession | undefined;
    try {
      const labs = d.scope === "all" ? await this.sources.all() : [this.sources.current()].filter((x): x is LabPayload => !!x && x.data.length > 0);
      if (!labs.length) throw new Error("There is no lab to back up yet.");
      const digest = await hash(labs.map((l) => l.data).join("\n"));
      if (trigger !== "manual" && d.skipUnchanged && st.lastHash === digest) {
        rec = { destination: id, time, ok: true, message: "No changes since the last backup", trigger };
        st.lastRun = time;
        st.failures = 0;
      } else {
        const opts = await this.archiveOptions(d);
        session = opts.keys;
        const provider = await providerFor(d);
        const files: string[] = [];
        let bytes = 0;
        let verified = 0;
        const gfs = d.gfs && d.gfs.daily + d.gfs.weekly + d.gfs.monthly + d.gfs.yearly > 0 ? d.gfs : undefined;
        for (const lab of labs) {
          const data = await pack(lab.data, opts);
          // Integrity check and a dry-run restore before anything is sent.
          await checkRestores(data, lab.data, opts);
          const template = archiveName(d.path || "{name}_{datetime}.opl", opts);
          const path = expandPath(template, { name: lab.name, id: lab.id, time });
          await provider.put(path, data);
          if (d.verify !== false && provider.get) {
            const back = await provider.get(path);
            if (back !== data) throw new Error(`${path} was uploaded, but reading it back gave different contents. The destination may be full or changing files.`);
            verified++;
          }
          files.push(path);
          bytes += data.length;
          if ((d.keep > 0 || gfs) && provider.list && provider.remove) {
            const { folder } = retentionKey(path);
            const names = (await provider.list(folder)).map((f) => f.name);
            for (const old of pruneWithRetention(names, template, { name: lab.name, id: lab.id }, d.keep, gfs)) await provider.remove(folder ? `${folder}/${old}` : old);
          }
        }
        const check = verified === files.length ? ", read back and checked" : ", checked before sending";
        rec = { destination: id, time, ok: true, message: (files.length === 1 ? `Saved ${files[0]}` : `Saved ${files.length} labs`) + check, files, bytes, trigger };
        st.lastRun = time;
        st.lastSuccess = time;
        st.lastHash = digest;
        st.failures = 0;
      }
    } catch (e) {
      rec = { destination: id, time, ok: false, message: (e as Error).message || String(e), trigger };
      st.lastRun = time;
      st.failures += 1;
    } finally {
      session?.wipe();
    }
    this.states = { ...this.states, [id]: st };
    this.persist();
    this.record(rec);
    const { [id]: _, ...rest } = this.running;
    this.running = rest;
    this.onResult?.(d, rec);
    return rec;
  }

  private async archiveOptions(d: Destination): Promise<ArchiveOptions> {
    const password = d.encrypt ? await secrets.get(d.id, "archivePassword") : null;
    if (d.encrypt && !password) throw new Error("This destination encrypts backups but has no password. Edit it and set one.");
    // One key derivation per run; every file still gets its own key. Wiped when the run ends.
    return { compress: !!d.compress, password, keys: password ? new KeySession(password) : undefined };
  }

  /** Destinations whose last runs failed (for a reminder that stays until they work again). */
  get failing(): Destination[] {
    return this.destinations.filter((d) => d.enabled && this.state(d.id).failures >= 2);
  }

  /** Reads the newest backup of a lab back from a destination and checks that it restores. */
  async checkLatest(id: string, lab: { id: string; name: string }): Promise<string> {
    const d = this.destinations.find((x) => x.id === id);
    if (!d) throw new Error("No such destination.");
    const provider = await providerFor(d);
    if (!provider.get || !provider.list) throw new Error(`${kindInfo(d.kind).label} destinations can't be read back from the app yet.`);
    const opts = await this.archiveOptions(d);
    const template = archiveName(d.path || "{name}_{datetime}.opl", opts);
    const { folder } = retentionKey(expandPath(template, { name: lab.name, id: lab.id, time: Date.now() }));
    const mine = (await provider.list(folder)).map((f) => f.name).filter(backupMatcher(template, lab)).sort();
    const newest = mine.at(-1);
    if (!newest) throw new Error("There's no backup of this lab there yet.");
    let text: string;
    try {
      text = await unpack(await provider.get(folder ? `${folder}/${newest}` : newest), opts.password, opts.keys);
    } finally {
      opts.keys?.wipe();
    }
    const p = validateProject(JSON.parse(text));
    return `${newest} restores: “${p.name}”, ${p.devices.length} devices, ${p.links.length} links.`;
  }

  async runAll() {
    for (const d of this.destinations) if (d.enabled) await this.run(d.id, "manual");
  }
}

export const backupManager = new BackupManager();
