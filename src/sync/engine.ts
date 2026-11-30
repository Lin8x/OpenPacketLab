// The sync engine: a durable outbox of local changes, pushed when online, and remote changes
// pulled and merged.
//
// Order of writes makes it safe to stop at any moment (closing the app, losing the network):
//   1. a local edit is written to the outbox before anything else,
//   2. the server stores pushed ops by ID, so pushing the same op again is harmless,
//   3. pulled ops are merged and saved before the pull cursor moves forward, and merging the same
//      op twice changes nothing.

import { Clock } from "./hlc";
import { apply, diff, fieldKey, fromFields, toFields, type Conflict, type Fields, type Op } from "./ops";
import type { ProjectFile } from "../engine/project";

export interface SyncStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

export interface Transport {
  /** Stores ops on the server. Must be idempotent by op ID. */
  push(ops: Op[]): Promise<void>;
  /** Ops stored after `since` (a server sequence number), oldest first. */
  pull(since: number): Promise<{ ops: Op[]; next: number }>;
}

interface LabState {
  fields: [string, string][];
  clocks: [string, string][];
  meta: { created: string; modified: string };
}

const BATCH = 500;

export class SyncEngine {
  private clock: Clock;
  constructor(
    private store: SyncStore,
    private transport: Transport,
    readonly node: string,
    lastClock: string | null = null,
    private newId: () => string = () => crypto.randomUUID(),
    now: () => number = Date.now,
  ) {
    this.clock = new Clock(node, lastClock, now);
  }

  static async open(store: SyncStore, transport: Transport, node: string, now?: () => number) {
    return new SyncEngine(store, transport, node, (await store.get<string>("clock")) ?? null, undefined, now);
  }

  private async lab(id: string): Promise<{ fields: Fields; clocks: Map<string, string>; meta: LabState["meta"] }> {
    const s = await this.store.get<LabState>(`lab:${id}`);
    return { fields: new Map(s?.fields ?? []), clocks: new Map(s?.clocks ?? []), meta: s?.meta ?? { created: new Date().toISOString(), modified: new Date().toISOString() } };
  }

  private async saveLab(id: string, l: { fields: Fields; clocks: Map<string, string>; meta: LabState["meta"] }) {
    await this.store.set(`lab:${id}`, { fields: [...l.fields], clocks: [...l.clocks], meta: l.meta } satisfies LabState);
    const labs = new Set((await this.store.get<string[]>("labs")) ?? []);
    if (!labs.has(id)) await this.store.set("labs", [...labs, id]);
  }

  async outbox(): Promise<Op[]> {
    return (await this.store.get<Op[]>("outbox")) ?? [];
  }

  async conflicts(): Promise<Conflict[]> {
    return (await this.store.get<Conflict[]>("conflicts")) ?? [];
  }

  async labs(): Promise<string[]> {
    return (await this.store.get<string[]>("labs")) ?? [];
  }

  /** Records the changes made to a lab since the last commit. Returns how many ops it queued. */
  async commit(labId: string, project: ProjectFile): Promise<number> {
    const l = await this.lab(labId);
    const ops = diff(labId, l.fields, toFields(project), () => this.clock.tick(), this.node, this.newId);
    if (!ops.length) return 0;
    await this.store.set("outbox", [...(await this.outbox()), ...ops]); // 1. durable first
    apply(l, ops);
    l.meta = { created: project.created, modified: project.modified };
    await this.saveLab(labId, l);
    await this.store.set("clock", this.clock.current);
    return ops.length;
  }

  /** The merged lab as the sync engine knows it. */
  async project(labId: string): Promise<ProjectFile | null> {
    const l = await this.lab(labId);
    if (!l.fields.size) return null;
    return fromFields(l.fields, l.meta);
  }

  /** Pushes the outbox, then pulls and merges. Returns the labs that changed. */
  async sync(): Promise<{ pushed: number; pulled: number; changed: string[]; conflicts: Conflict[] }> {
    let pushed = 0;
    for (;;) {
      const box = await this.outbox();
      if (!box.length) break;
      const batch = box.slice(0, BATCH);
      // Pushed ops stay in "sent" until they come back in a pull, so a concurrent change to the
      // same field from another device is still recognised as a conflict, even after a restart.
      await this.store.set("sent", [...((await this.store.get<Op[]>("sent")) ?? []), ...batch]);
      await this.transport.push(batch);
      const done = new Set(batch.map((o) => o.id));
      await this.store.set("outbox", (await this.outbox()).filter((o) => !done.has(o.id)));
      pushed += batch.length;
    }

    let since = (await this.store.get<number>("cursor")) ?? 0;
    let pulled = 0;
    const changed = new Set<string>();
    const found: Conflict[] = [];
    const sent = (await this.store.get<Op[]>("sent")) ?? [];
    const pending = new Map<string, Op>();
    for (const o of [...sent, ...(await this.outbox())]) pending.set(fieldKey(o.entity, o.key, o.field), o);
    const seen = new Set<string>();
    for (;;) {
      const { ops, next } = await this.transport.pull(since);
      if (!ops.length) break;
      const byLab = new Map<string, Op[]>();
      for (const op of ops) {
        this.clock.receive(op.hlc);
        if (!byLab.has(op.lab)) byLab.set(op.lab, []);
        byLab.get(op.lab)!.push(op);
      }
      for (const [lab, list] of byLab) {
        const l = await this.lab(lab);
        const before = JSON.stringify([...l.fields]);
        found.push(...apply(l, list, pending));
        if (JSON.stringify([...l.fields]) !== before) changed.add(lab);
        await this.saveLab(lab, l);
      }
      await this.store.set("clock", this.clock.current);
      for (const o of ops) seen.add(o.id);
      since = next;
      await this.store.set("cursor", since); // 3. only after the merge is saved
      pulled += ops.length;
    }
    if (seen.size) await this.store.set("sent", sent.filter((o) => !seen.has(o.id)));
    if (found.length) {
      const all = await this.conflicts();
      const ids = new Set(all.map((c) => c.id));
      await this.store.set("conflicts", [...all, ...found.filter((c) => !ids.has(c.id))]);
    }
    return { pushed, pulled, changed: [...changed], conflicts: found };
  }

  /** Resolves a conflict: keep the current value, or use the other one (a new edit that syncs). */
  async resolve(conflictId: string, useOther: boolean) {
    const all = await this.conflicts();
    const c = all.find((x) => x.id === conflictId);
    if (!c) return;
    if (useOther) {
      const l = await this.lab(c.lab);
      const op: Op = { id: this.newId(), lab: c.lab, entity: c.entity, key: c.key, field: c.field, value: c.other, hlc: this.clock.tick(), node: this.node };
      await this.store.set("outbox", [...(await this.outbox()), op]);
      apply(l, [op]);
      await this.saveLab(c.lab, l);
      await this.store.set("clock", this.clock.current);
    }
    await this.store.set("conflicts", all.filter((x) => x.id !== conflictId));
  }
}

/** A SyncStore in memory (tests). */
export class MemoryStore implements SyncStore {
  data = new Map<string, string>();
  async get<T>(key: string) {
    const v = this.data.get(key);
    return v === undefined ? undefined : (JSON.parse(v) as T);
  }
  async set(key: string, value: unknown) {
    this.data.set(key, JSON.stringify(value));
  }
}
