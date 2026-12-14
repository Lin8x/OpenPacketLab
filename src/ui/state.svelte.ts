// Application state: the network, the project, selection, tools, the
// simulation clock and timeline, and undo history.

import { Network, autoCable, cableFitsPort, cableWorks, type CableType, type Device, type Port, type Transmission, type DropRecord } from "../engine/network";
import { LIBRARY, createDevice, loadProject, serializeProject, type NoteRecord, type ProjectFile, type DeviceTemplate, type LabGuide } from "../engine/project";
import { Host } from "../engine/devices/host";
import { IosDevice } from "../engine/devices/ios";
import { Router } from "../engine/devices/router";
import { Switch } from "../engine/devices/switch";
import { ALL_PROTOCOLS } from "../engine/packets";
import { CliSession } from "../engine/cli/session";
import { HostPrompt, browse } from "../engine/cli/hostcmd";
import { Determinism, buildSettled } from "../engine/replay";
import { backups } from "./storage";
import { prefs } from "./prefs.svelte";

export type Tool = "select" | "connect" | "note" | "area" | "delete" | "pdu";
export type CableChoice = "auto" | CableType;

export interface SimEvent {
  id: number;
  time: number;
  from: string;
  to: string;
  proto: string;
  info: string;
  status: Transmission["status"] | "dropped";
  tx?: Transmission;
  drop?: DropRecord;
  /** Simulation steps completed when the event happened (its place on the timeline). */
  step: number;
}

/** Something the user did in simulation mode, recorded so it can be replayed. */
export type TimelineInput =
  | { kind: "step"; filters: string[] }
  | { kind: "pdu"; src: string; dst: string }
  | { kind: "ff"; ms: number }
  | { kind: "browse"; device: string; url: string }
  | { kind: "term"; device: string; shell: "cli" | "prompt"; op: "input" | "abort" | "end"; line?: string };

/** Terminal contents carried into a rebuilt network. */
interface TermCarry {
  device: string;
  shell: "cli" | "prompt";
  buffer: string;
  history: string[];
  mode?: CliSession["mode"];
  ctx?: CliSession["ctx"];
  /** The session was mid-command; print a fresh prompt. */
  reprompt: boolean;
}

/**
 * A simulation run that can be rewound. The network is rebuilt from `base`
 * with a fixed seed, so replaying `entries` reproduces the same frames.
 */
interface Timeline {
  base: ProjectFile;
  at: number;
  seed: number;
  delays: Record<string, number>;
  pdus: UserPdu[];
  browsers: Record<string, BrowserView>;
  pduSeq: number;
  eventSeq: number;
  terms: TermCarry[];
  entries: TimelineInput[];
  /** Entries applied to the live network. */
  cursor: number;
  /** The network was changed in a way that is not recorded, so it cannot be replayed. */
  stale: boolean;
}

export interface UserPdu {
  id: number;
  src: string;
  dst: string;
  dstIp: string;
  status: "pending" | "successful" | "failed";
  detail: string;
  time: number;
  repeat?: boolean;
}

/** What a host's web browser is showing. */
export interface BrowserView {
  url: string;
  loading: boolean;
  /** Request number, so a late answer to an older request is ignored. */
  req?: number;
  result?: { ok: boolean; status?: number; body: string; error?: string };
}

/** Inputs that start traffic, sent again when a run is restarted from a changed network. */
function startsTraffic(e: TimelineInput): boolean {
  if (e.kind === "pdu" || e.kind === "browse") return true;
  return e.kind === "term" && e.shell === "prompt" && e.op === "input" && /^\s*(ping|tracert|traceroute|nslookup|telnet|ssh)\b/i.test(e.line ?? "");
}

export interface Toast {
  id: number;
  text: string;
  kind: "info" | "error" | "success";
}

export interface DeviceWindowState {
  id: string;
  tab: string;
  x: number;
  y: number;
  z: number;
}

const MAX_EVENTS = 3000;

class AppState {
  net = $state.raw(new Network());
  /** Incremented whenever the engine changes so views re-render. */
  tick = $state(0);
  name = $state("Untitled Lab");
  description = $state("");
  /** Instructions of a built-in lab (or any lab file that carries a guide). */
  guide = $state<LabGuide | null>(null);
  guideOpen = $state(true);
  created = $state(new Date().toISOString());
  projectId = $state<string>(crypto.randomUUID());
  filePath = $state<string | null>(null);
  dirty = $state(false);
  notes = $state<NoteRecord[]>([]);
  view = $state({ x: 0, y: 0, zoom: 1 });

  selection = $state<Set<string>>(new Set());
  selectedLink = $state<string | null>(null);
  tool = $state<Tool>("select");
  cable = $state<CableChoice>("auto");
  pendingConnect = $state<{ device: string; port: string } | null>(null);
  pendingPdu = $state<string | null>(null);
  placing = $state<DeviceTemplate | null>(null);

  mode = $state<"realtime" | "simulation">("realtime");
  paused = $state(false);
  playing = $state(false);
  speed = $state(1);
  events = $state.raw<SimEvent[]>([]);
  /** Events after the current point of a rewound run; stepping forward replays them. */
  futureEvents = $state.raw<SimEvent[]>([]);
  selectedEvent = $state<number | null>(null);
  filters = $state<Set<string>>(new Set(["ARP", "ICMP", "DHCP", "DNS", "HTTP", "HTTPS", "TCP", "UDP", "Telnet", "SSH", "FTP", "TFTP", "RIP", "OSPF", "EIGRP", "Syslog"]));
  /** Frames currently animating in simulation mode. */
  animating = $state.raw<{ tx: Transmission; start: number }[]>([]);
  pdus = $state<UserPdu[]>([]);
  /** Web browser state per host, kept here so a rewind or replay can update it. */
  browsers = $state<Record<string, BrowserView>>({});
  private browseSeq = 0;
  /** Timeline position (steps taken) and length, for the simulation panel. */
  simStep = $state(0);
  simSteps = $state(0);
  /** Rewinding is unavailable because the network changed during the run. */
  simStale = $state(false);

  windows = $state<DeviceWindowState[]>([]);
  toasts = $state<Toast[]>([]);
  sheet = $state<null | "welcome" | "backups" | "prefs" | "about" | "project" | "shortcuts" | "import" | "sync" | "image">("welcome");
  /** Diagram mode: the canvas drawn as a clean, labelled network diagram. */
  diagramMode = $state(false);
  importReport = $state<import("../interop/packettracer").ImportReport | null>(null);
  palette = $state(false);
  showLibrary = $state(true);
  showInspector = $state(true);

  /** Persistent terminal sessions per device so history survives closing windows. */
  clis = new Map<string, CliSession>();
  prompts = new Map<string, HostPrompt>();

  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private unsub?: () => void;
  private bumpQueued = false;
  private zCounter = 10;
  private pduSeq = 1;
  private eventSeq = 1;
  private toastSeq = 1;
  private tl: Timeline | null = null;
  private det: Determinism | null = null;
  private replaying = false;
  private stepIndex = 0;

  constructor() {
    this.attach(this.net);
  }

  // ---------------------------------------------------------------- engine

  private attach(net: Network) {
    this.unsub?.();
    this.unsub = net.on((e) => {
      if (e.type === "tx" && this.mode === "simulation" && this.filters.has(e.tx.proto)) {
        this.pushEvent({ id: this.eventSeq++, time: e.tx.time, from: e.tx.from, to: e.tx.to, proto: e.tx.proto, info: e.tx.summary, status: "in-flight", tx: e.tx, step: this.stepIndex });
      } else if (e.type === "drop" && this.mode === "simulation" && this.filters.has(e.drop.proto)) {
        this.pushEvent({ id: this.eventSeq++, time: e.drop.time, from: e.drop.device, to: e.drop.device, proto: e.drop.proto, info: e.drop.reason, status: "dropped", drop: e.drop, step: this.stepIndex });
      } else if (e.type === "topology") this.markDirty();
      this.bump();
    });
    // Anything that queues engine work outside a recorded input (a GUI edit,
    // the web browser, a power switch) makes the run impossible to replay.
    const schedule = net.schedule.bind(net);
    const transmit = net.transmit.bind(net);
    net.schedule = (delay, fn, owner) => {
      this.engineTouched();
      return schedule(delay, fn, owner);
    };
    net.transmit = (port, frame) => {
      this.engineTouched();
      transmit(port, frame);
    };
  }

  private pushEvent(ev: SimEvent) {
    const list = this.events.length >= MAX_EVENTS ? this.events.slice(-MAX_EVENTS + 500) : this.events.slice();
    list.push(ev);
    this.events = list;
  }

  bump() {
    if (this.bumpQueued) return;
    this.bumpQueued = true;
    queueMicrotask(() => {
      this.bumpQueued = false;
      this.tick++;
    });
  }

  /** Marks the project as changed. Pass `layout` for changes that do not affect the network (positions, notes, names). */
  markDirty(layout = false) {
    this.dirty = true;
    if (!layout) this.markStale();
  }

  device(id: string | null | undefined): Device | undefined {
    return id ? this.net.devices.get(id) : undefined;
  }

  get selectedDevices(): Device[] {
    void this.tick;
    return [...this.selection].map((id) => this.net.devices.get(id)).filter(Boolean) as Device[];
  }

  // ---------------------------------------------------------------- clock

  private lastFrame = 0;
  private stepBusy = false;

  frame(now: number) {
    const dt = this.lastFrame ? Math.min(100, now - this.lastFrame) : 16;
    this.lastFrame = now;
    if (this.mode === "realtime" && !this.paused) {
      this.net.advance(dt * this.speed);
      this.bump();
    } else if (this.mode === "simulation") {
      const dur = this.animDuration();
      if (this.animating.length && now - this.animating[0].start > dur) {
        this.animating = [];
        this.stepBusy = false;
        this.bump();
      }
      if (this.playing && !this.stepBusy) this.step();
    }
    this.updatePdus();
  }

  animDuration() {
    return 700 / this.speed;
  }

  /** Simulation mode: advance to the next visible batch of frames. */
  step() {
    if (this.mode !== "simulation" || this.stepBusy) return;
    const tl = this.live();
    let delivered: Transmission[];
    if (tl && tl.cursor < tl.entries.length) {
      // After a rewind, stepping forward replays what was recorded.
      delivered = this.det!.run(() => {
        const d = this.applyEntry(tl.entries[tl.cursor++]) ?? [];
        this.applyUntil(this.stepIndex);
        return d;
      });
      this.futureEvents = this.futureEvents.filter((e) => e.step > this.stepIndex);
      this.syncTimeline();
    } else delivered = this.record({ kind: "step", filters: [...this.filters] }) ?? [];
    if (!delivered.length) {
      if (this.playing) {
        this.playing = false;
        this.toast("No more events. The simulation is idle.");
      }
      this.bump();
      return;
    }
    this.stepBusy = true;
    this.animating = delivered.map((tx) => ({ tx, start: performance.now() }));
    this.bump();
  }

  setMode(m: "realtime" | "simulation") {
    if (m === this.mode) return;
    this.mode = m;
    this.playing = false;
    this.animating = [];
    this.stepBusy = false;
    if (m === "simulation") {
      this.events = [];
      this.beginTimeline();
    } else {
      this.tl = null;
      this.det = null;
      this.futureEvents = [];
      this.syncTimeline();
    }
    this.bump();
  }

  /** Starts a fresh run from the current setup, discarding the recorded one. */
  resetSimulation() {
    if (this.mode === "simulation") {
      this.beginTimeline({ pdus: this.pdus.filter((p) => p.status !== "pending").map((p) => ({ ...p })), resend: [], dropPending: true });
    } else {
      this.events = [];
      this.selectedEvent = null;
      for (const d of this.net.devices.values()) clearCaches(d);
    }
    this.playing = false;
    this.toast("Simulation cleared: event list, ARP caches and MAC tables cleared.");
    this.bump();
  }

  /** Goes back to where the run started, keeping recorded pings and commands so they play again. */
  restartSimulation() {
    if (this.mode !== "simulation") return;
    if (!this.tl || this.tl.stale) {
      // Start over from the current setup, sending this run's pings,
      // web requests and ping/tracert commands again.
      const old = this.tl;
      const carry = old ? { pdus: structuredClone(old.pdus), resend: old.entries.filter(startsTraffic), dropPending: true } : undefined;
      this.beginTimeline(carry);
      this.playing = false;
      this.toast(carry?.resend.length ? "Started a new run from the current setup. Your pings and requests will be sent again." : "Started a new run from the current setup.");
      return;
    }
    this.goToStep(0);
  }

  stepBack() {
    if (this.simStep > 0) this.goToStep(this.simStep - 1);
  }

  /** Rewinds (or replays forward) to the moment the event happened. */
  rewindTo(eventId: number) {
    const e = this.events.find((x) => x.id === eventId) ?? this.futureEvents.find((x) => x.id === eventId);
    if (!e) return;
    this.goToStep(e.step);
    if (this.events.some((x) => x.id === eventId)) this.selectedEvent = eventId;
  }

  get canRewind() {
    return this.mode === "simulation" && !this.simStale && this.simSteps > 0;
  }

  /** Rebuilds the network and replays the recorded run up to `k` steps. */
  goToStep(k: number) {
    const tl = this.live();
    if (!tl) return;
    const total = this.stepIndex + tl.entries.slice(tl.cursor).filter((e) => e.kind === "step").length;
    k = Math.max(0, Math.min(total, Math.round(k)));
    const keep = this.selectedEvent;
    const known = new Map([...this.events, ...this.futureEvents].map((e) => [e.id, e]));
    this.playing = false;
    this.replaying = true;
    try {
      this.rebuild();
      this.det!.run(() => this.applyUntil(k));
    } finally {
      this.replaying = false;
    }
    const now = new Set(this.events.map((e) => e.id));
    this.futureEvents = [...known.values()].filter((e) => !now.has(e.id) && e.step > k).sort((a, b) => a.id - b.id);
    this.selectedEvent = keep !== null && known.has(keep) ? keep : null;
    this.syncTimeline();
    this.bump();
  }

  fastForward(ms = 30000) {
    this.record({ kind: "ff", ms });
    this.toast(`Time moved forward ${Math.round(ms / 1000)} seconds.`);
    this.bump();
  }

  // ------------------------------------------------------------- timeline

  /** The current timeline, if it can be replayed. */
  private live(): Timeline | null {
    return this.mode === "simulation" && this.tl && !this.tl.stale ? this.tl : null;
  }

  private engineTouched() {
    if (this.det?.active || this.replaying) return;
    this.markStale();
  }

  private markStale() {
    const tl = this.live();
    if (!tl || this.replaying) return;
    tl.stale = true;
    this.futureEvents = [];
    this.syncTimeline();
    this.toast("The network changed, so this run can no longer be rewound. Press Restart to begin a new run from the current setup.");
  }

  private syncTimeline() {
    const tl = this.live();
    this.simStale = this.mode === "simulation" && !!this.tl?.stale;
    this.simStep = tl ? this.stepIndex : 0;
    this.simSteps = tl ? this.stepIndex + tl.entries.slice(tl.cursor).filter((e) => e.kind === "step").length : 0;
  }

  /** Captures the current setup as the start of a new run and rebuilds the network from it. */
  private beginTimeline(carry?: { pdus: UserPdu[]; resend: TimelineInput[]; dropPending?: boolean }) {
    // Pings and web requests still waiting for an answer would die with the
    // old network, so they are sent again at the start of the new run.
    const all = structuredClone($state.snapshot(this.pdus)) as UserPdu[];
    const pdus = carry?.pdus ?? all.filter((p) => p.status !== "pending");
    const views = structuredClone($state.snapshot(this.browsers)) as Record<string, BrowserView>;
    const browsers = Object.fromEntries(Object.entries(views).filter(([, v]) => !v.loading));
    const resend = carry?.resend ?? [
      ...all.filter((p) => p.status === "pending").map((p): TimelineInput => ({ kind: "pdu", src: p.src, dst: p.dst })),
      ...Object.entries(views)
        .filter(([, v]) => v.loading)
        .map(([device, v]): TimelineInput => ({ kind: "browse", device, url: v.url })),
    ];
    if (carry?.dropPending) for (const [id, v] of Object.entries(views)) if (v.loading) browsers[id] = { url: v.url, loading: false };
    const delays: Record<string, number> = {};
    for (const d of this.net.devices.values()) if (d instanceof Switch) delays[d.id] = d.forwardDelay;
    const terms: TermCarry[] = [];
    for (const [device, s] of this.clis) terms.push({ device, shell: "cli", buffer: s.buffer, history: [...s.history], mode: s.mode, ctx: structuredClone($state.snapshot(s.ctx)), reprompt: s.busy || !!s.pending || !!s.remote });
    for (const [device, p] of this.prompts) terms.push({ device, shell: "prompt", buffer: p.buffer, history: [...p.history], reprompt: p.busy || !!p.remote });
    this.tl = {
      base: this.snapshot(),
      at: this.net.time,
      seed: Math.floor(Math.random() * 0x7fffffff),
      delays,
      pdus,
      browsers,
      pduSeq: this.pduSeq,
      eventSeq: this.eventSeq,
      terms,
      entries: resend,
      cursor: 0,
      stale: false,
    };
    this.futureEvents = [];
    this.selectedEvent = null;
    this.replaying = true;
    try {
      this.rebuild();
      this.det!.run(() => this.applyUntil(0));
    } finally {
      this.replaying = false;
    }
    this.syncTimeline();
  }

  /** Replaces the network with a fresh, settled copy of the timeline's start. */
  private rebuild() {
    const tl = this.tl!;
    const positions = new Map([...this.net.devices.values()].map((d) => [d.id, { x: d.x, y: d.y }]));
    this.det = new Determinism(tl.seed);
    const net = this.det.run(() => {
      const { net } = buildSettled(tl.base, tl.at, (d) => {
        if (d instanceof Switch && tl.delays[d.id] !== undefined) d.forwardDelay = tl.delays[d.id];
      });
      for (const d of net.devices.values()) clearCaches(d);
      return net;
    });
    for (const d of net.devices.values()) {
      const p = positions.get(d.id);
      if (p) Object.assign(d, p);
    }
    this.net = net;
    this.attach(net);
    this.clis.clear();
    this.prompts.clear();
    for (const t of tl.terms) {
      const d = net.devices.get(t.device);
      if (t.shell === "cli" && d instanceof IosDevice) {
        const s = new CliSession(d);
        s.buffer = t.buffer;
        s.history = [...t.history];
        if (t.mode) s.mode = t.mode;
        if (t.ctx) s.ctx = structuredClone(t.ctx);
        if (t.reprompt) s.buffer += `\n${s.prompt()}`;
        this.clis.set(d.id, s);
      } else if (t.shell === "prompt" && d instanceof Host) {
        const p = new HostPrompt(d);
        p.buffer = t.buffer;
        p.history = [...t.history];
        if (t.reprompt) p.buffer += `\n${p.prompt()}`;
        this.prompts.set(d.id, p);
      }
    }
    this.events = [];
    this.animating = [];
    this.stepBusy = false;
    this.pdus = structuredClone(tl.pdus);
    this.browsers = structuredClone(tl.browsers);
    this.pduSeq = tl.pduSeq;
    this.eventSeq = tl.eventSeq;
    this.stepIndex = 0;
    tl.cursor = 0;
  }

  /** Applies recorded entries until `k` steps are done, plus anything recorded right after. */
  private applyUntil(k: number) {
    const tl = this.tl!;
    while (tl.cursor < tl.entries.length) {
      const e = tl.entries[tl.cursor];
      if (e.kind === "step" && this.stepIndex >= k) break;
      tl.cursor++;
      this.applyEntry(e);
    }
  }

  /** Records a user input on the timeline (dropping any undone future) and applies it. */
  private record(e: TimelineInput): Transmission[] | undefined {
    const tl = this.live();
    if (!tl) {
      // Keep pings sent after a change so Restart can send them again.
      if (this.mode === "simulation" && this.tl?.stale && startsTraffic(e)) this.tl.entries.push(e);
      return this.applyEntry(e);
    }
    if (tl.cursor < tl.entries.length) {
      tl.entries.length = tl.cursor;
      this.futureEvents = [];
    }
    tl.entries.push(e);
    tl.cursor++;
    const r = this.det!.run(() => this.applyEntry(e));
    this.syncTimeline();
    return r;
  }

  private applyEntry(e: TimelineInput): Transmission[] | undefined {
    switch (e.kind) {
      case "step": {
        this.stepIndex++;
        const shown = new Set(e.filters);
        const delivered = this.net.step((tx) => shown.has(tx.proto));
        if (delivered.length) {
          const ids = new Set(delivered.map((t) => t.id));
          this.events = this.events.map((ev) => (ev.tx && ids.has(ev.tx.id) ? { ...ev, status: ev.tx.status } : ev));
        }
        return delivered;
      }
      case "pdu":
        this.sendPdu(e.src, e.dst);
        return;
      case "ff":
        this.net.advance(e.ms);
        return;
      case "browse": {
        const h = this.device(e.device);
        if (!(h instanceof Host)) return;
        const seq = ++this.browseSeq;
        const id = e.device;
        this.browsers[id] = { url: e.url, loading: true, req: seq };
        browse(h, e.url, (r) => {
          if (this.browsers[id]?.req !== seq) return;
          this.browsers[id] = { url: e.url, loading: false, req: seq, result: { ok: r.ok, status: r.status, body: r.body, error: r.error } };
          this.bump();
        });
        return;
      }
      case "term": {
        const d = this.device(e.device);
        const s = e.shell === "cli" ? (d instanceof IosDevice ? this.cliFor(d) : undefined) : d instanceof Host ? this.promptFor(d) : undefined;
        if (!s) return;
        if (e.op === "input") s.input(e.line ?? "");
        else if (e.op === "abort") s.abort();
        else if (s instanceof CliSession) s.end();
        return;
      }
    }
  }

  /** Terminal input, recorded in simulation mode so a rewind replays it. */
  termOp(session: { input(l: string): void; abort(): void; end?(): void }, op: "input" | "abort" | "end", line = "") {
    const target = session instanceof CliSession ? { device: session.dev.id, shell: "cli" as const } : session instanceof HostPrompt ? { device: session.host.id, shell: "prompt" as const } : null;
    if (target && (this.clis.get(target.device) === session || this.prompts.get(target.device) === session)) {
      this.record({ kind: "term", ...target, op, line });
    } else if (op === "input") session.input(line);
    else if (op === "abort") session.abort();
    else session.end?.();
    this.bump();
  }

  // ---------------------------------------------------------------- PDUs

  addPdu(srcId: string, dstId: string) {
    const src = this.device(srcId);
    const dst = this.device(dstId);
    if (!src || !dst) return;
    if (!primaryIp(dst)) return this.toast(`${dst.hostname} has no IP address yet.`, "error");
    if (!stackOf(src)) return this.toast(`${src.hostname} cannot send IP packets.`, "error");
    this.record({ kind: "pdu", src: srcId, dst: dstId });
    this.bump();
  }

  /** Opens a page in a host's web browser (recorded in simulation mode). */
  browse(hostId: string, url: string) {
    if (!url.trim()) return;
    this.record({ kind: "browse", device: hostId, url });
    this.bump();
  }

  private sendPdu(srcId: string, dstId: string) {
    const src = this.device(srcId);
    const dst = this.device(dstId);
    const ip = dst && primaryIp(dst);
    const stack = src && stackOf(src);
    if (!ip || !stack) return;
    const pdu: UserPdu = { id: this.pduSeq++, src: srcId, dst: dstId, dstIp: ip, status: "pending", detail: "Waiting", time: this.net.time };
    this.pdus = [...this.pdus, pdu];
    stack.sendEcho(ip, { timeout: 4000, seq: 10000 + pdu.id }, (r) => {
      const p = this.pdus.find((x) => x.id === pdu.id);
      if (!p) return;
      p.status = r.kind === "reply" ? "successful" : "failed";
      p.detail = r.kind === "reply" ? `Reply from ${r.from} in ${Math.max(0, Math.round(r.rtt ?? 0))} ms` : r.kind === "timeout" ? "Request timed out" : r.kind === "ttl-exceeded" ? `TTL expired at ${r.from}` : `Unreachable${r.from ? " from " + r.from : ""}`;
      this.pdus = [...this.pdus];
    });
  }

  private updatePdus() {}

  removePdu(id: number) {
    this.pdus = this.pdus.filter((p) => p.id !== id);
  }

  // ------------------------------------------------------------- topology

  private counter(prefix: string): number {
    let n = 0;
    const re = new RegExp(`^${prefix.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}(\\d+)$`);
    for (const d of this.net.devices.values()) {
      const m = d.hostname.match(re);
      if (m) n = Math.max(n, Number(m[1]));
    }
    return n + 1;
  }

  addDevice(t: DeviceTemplate, x: number, y: number): Device {
    this.checkpoint();
    const id = `d${Math.random().toString(36).slice(2, 9)}`;
    const name = `${t.prefix}${this.counter(t.prefix)}`;
    const d = createDevice(t.kind, id, name, t.variant);
    if (d instanceof Router || d instanceof Switch) d.cfg.hostname = name;
    if (d instanceof Switch && prefs.fastStp) d.forwardDelay = 1500;
    d.x = Math.round(x);
    d.y = Math.round(y);
    this.net.add(d);
    this.selection = new Set([id]);
    this.selectedLink = null;
    this.markDirty();
    return d;
  }

  removeDevices(ids: string[]) {
    if (!ids.length) return;
    this.checkpoint();
    for (const id of ids) {
      this.net.remove(id);
      this.clis.delete(id);
      this.prompts.delete(id);
      this.windows = this.windows.filter((w) => w.id !== id);
    }
    this.selection = new Set();
    this.markDirty();
  }

  removeLink(id: string) {
    this.checkpoint();
    this.net.disconnect(id);
    if (this.selectedLink === id) this.selectedLink = null;
    this.markDirty();
  }

  moveDevices(ids: string[], dx: number, dy: number) {
    for (const id of ids) {
      const d = this.device(id);
      if (!d) continue;
      d.x += dx;
      d.y += dy;
    }
    this.markDirty(true);
    this.bump();
  }

  /** Ports on a device that the current cable can use. */
  usablePorts(d: Device): Port[] {
    return d.ports.filter((p) => !p.link && (this.cable === "auto" || cableFitsPort(this.cable, p)));
  }

  /** Connects two devices. Returns an error string on failure. */
  connect(a: Port, b: Port): string | null {
    if (a.device === b.device) return "A device cannot be connected to itself.";
    let cable: CableType | null = this.cable === "auto" ? autoCable(a, b) : this.cable;
    if (!cable) return `${a.short} and ${b.short} use different media. Pick other ports.`;
    if (!cableFitsPort(cable, a) || !cableFitsPort(cable, b)) return "That cable does not fit these ports.";
    this.checkpoint();
    // Console cables run from a host's serial/RS-232 side; model them on the console port.
    this.net.connect(a, b, cable);
    this.markDirty();
    if (!cableWorks(cable, a, b)) this.toast("Connected, but this cable type will not bring the link up. Try the other copper cable.", "error");
    return null;
  }

  autoPortPair(a: Device, b: Device): [Port, Port] | null {
    const pa = this.usablePorts(a).filter((p) => p.media !== "console");
    const pb = this.usablePorts(b).filter((p) => p.media !== "console");
    // Prefer matching media, fastest first.
    for (const media of ["copper", "fiber", "serial"] as const) {
      const x = pa.filter((p) => p.media === media);
      const y = pb.filter((p) => p.media === media);
      if (x.length && y.length) return [x[0], y[0]];
    }
    return null;
  }

  // ---------------------------------------------------------------- undo

  snapshot(): ProjectFile {
    return serializeProject(this.net, { name: this.name, description: this.description, created: this.created, notes: $state.snapshot(this.notes) as NoteRecord[], view: { ...this.view }, guide: this.guide ? ($state.snapshot(this.guide) as LabGuide) : null });
  }

  checkpoint() {
    this.undoStack.push(JSON.stringify(this.snapshot()));
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
  }

  get canUndo() {
    void this.tick;
    return this.undoStack.length > 0;
  }

  get canRedo() {
    void this.tick;
    return this.redoStack.length > 0;
  }

  undo() {
    const s = this.undoStack.pop();
    if (!s) return;
    this.redoStack.push(JSON.stringify(this.snapshot()));
    this.restore(JSON.parse(s), true);
  }

  redo() {
    const s = this.redoStack.pop();
    if (!s) return;
    this.undoStack.push(JSON.stringify(this.snapshot()));
    this.restore(JSON.parse(s), true);
  }

  // ---------------------------------------------------------- project I/O

  /** Replaces the current network with the project's contents. */
  restore(data: unknown, keepIdentity = false) {
    const { net, project } = loadProject(data);
    this.net = net;
    this.attach(net);
    this.name = project.name;
    this.description = project.description ?? "";
    this.guide = project.guide ?? null;
    if (!keepIdentity) this.guideOpen = true;
    this.created = project.created;
    this.notes = project.notes;
    if (project.view) this.view = project.view;
    if (!keepIdentity) {
      this.projectId = crypto.randomUUID();
      this.undoStack = [];
      this.redoStack = [];
      this.filePath = null;
      this.windows = [];
      this.events = [];
      this.pdus = [];
    }
    for (const d of net.devices.values()) if (d instanceof Switch && prefs.fastStp) d.forwardDelay = 1500;
    this.clis.clear();
    this.prompts.clear();
    this.selection = new Set();
    this.selectedLink = null;
    this.dirty = true;
    if (this.mode === "simulation") {
      this.events = [];
      this.beginTimeline();
    }
    this.bump();
  }

  newProject() {
    this.restore({ format: "openpacketlab", version: 1, name: "Untitled Lab", created: new Date().toISOString(), modified: new Date().toISOString(), devices: [], links: [], notes: [] });
    this.view = { x: 0, y: 0, zoom: 1 };
    this.dirty = false;
  }

  async backupNow(label?: string) {
    await backups.save(this.projectId, this.name, JSON.stringify(this.snapshot()), label);
  }

  /** A password request shown as a sheet (see Sheets.svelte). */
  passwordRequest = $state<{ message: string; resolve: (v: string | null) => void } | null>(null);

  askPassword(message: string): Promise<string | null> {
    this.passwordRequest?.resolve(null);
    return new Promise((resolve) => (this.passwordRequest = { message, resolve }));
  }

  /** Asks for a new passphrase to encrypt an export (see Sheets.svelte). */
  exportRequest = $state<{ what: string; resolve: (v: { password: string | null } | null) => void } | null>(null);

  /** Resolves to { password } (null password = export unencrypted), or null when cancelled. */
  askExportPassphrase(what: string): Promise<{ password: string | null } | null> {
    this.exportRequest?.resolve(null);
    return new Promise((resolve) => (this.exportRequest = { what, resolve }));
  }

  toast(text: string, kind: Toast["kind"] = "info") {
    const t = { id: this.toastSeq++, text, kind };
    this.toasts = [...this.toasts, t];
    setTimeout(() => (this.toasts = this.toasts.filter((x) => x.id !== t.id)), kind === "error" ? 6000 : 3500);
  }

  // ------------------------------------------------------------ windows

  openWindow(id: string, tab?: string) {
    const existing = this.windows.find((w) => w.id === id);
    if (existing) {
      existing.z = ++this.zCounter;
      if (tab) existing.tab = tab;
      this.windows = [...this.windows];
      return;
    }
    const d = this.device(id);
    if (!d) return;
    const defTab = tab ?? (d instanceof IosDevice ? "cli" : d instanceof Host ? "desktop" : "config");
    const n = this.windows.length;
    this.windows = [...this.windows, { id, tab: defTab, x: 120 + n * 28, y: 90 + n * 28, z: ++this.zCounter }];
  }

  focusWindow(id: string) {
    const w = this.windows.find((x) => x.id === id);
    if (w) {
      w.z = ++this.zCounter;
      this.windows = [...this.windows];
    }
  }

  closeWindow(id: string) {
    this.windows = this.windows.filter((w) => w.id !== id);
  }

  cliFor(d: IosDevice): CliSession {
    let s = this.clis.get(d.id);
    if (!s) {
      s = new CliSession(d);
      s.open();
      this.clis.set(d.id, s);
    }
    return s;
  }

  promptFor(h: Host): HostPrompt {
    let p = this.prompts.get(h.id);
    if (!p) {
      p = new HostPrompt(h);
      p.open();
      this.prompts.set(h.id, p);
    }
    return p;
  }
}

/** Empties ARP caches and MAC address tables. */
function clearCaches(d: Device) {
  if (d instanceof Host || d instanceof Router || d instanceof Switch) d.stack.clearArp();
  if (d instanceof Switch) d.clearMacTable();
}

export function stackOf(d: Device) {
  if (d instanceof Host) return d.stack;
  if (d instanceof Router || d instanceof Switch) return d.stack;
  return undefined;
}

export function primaryIp(d: Device): string | undefined {
  if (d instanceof Host) return d.active.ip || undefined;
  if (d instanceof Router || d instanceof Switch) {
    const ifs = d.stack.interfaces().filter((i) => i.ip && i.isUp());
    return (ifs.find((i) => !/^Loopback/i.test(i.name)) ?? ifs[0])?.ip;
  }
  return undefined;
}

export const app = new AppState();
export { LIBRARY, ALL_PROTOCOLS };
