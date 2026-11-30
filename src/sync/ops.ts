// Turning edits into small operations, and operations back into a lab.
//
// A lab is split into fields: the lab's own name, description and view, and each top-level field
// of every device, link and note ("device:R1:config", "note:n3:text"). An edit becomes one
// operation per changed field. Merging is last-writer-wins per field by hybrid logical clock, so
// two people editing different devices, or different fields of one device, never lose anything.
// Deletes are tombstones (a "_deleted" field), so a delete and an edit made offline resolve the
// same way everywhere. When two devices change the same field differently while offline, the
// losing value is kept as a conflict for the user to look at.

import type { ProjectFile } from "../engine/project";

export type Entity = "lab" | "device" | "link" | "note";

export interface Op {
  /** Unique ID; applying the same op twice changes nothing. */
  id: string;
  lab: string;
  entity: Entity;
  /** The device/link/note ID ("" for the lab itself). */
  key: string;
  field: string;
  /** JSON value; undefined is sent as null. */
  value: unknown;
  hlc: string;
  /** The device that made the change. */
  node: string;
}

export interface Conflict {
  id: string;
  lab: string;
  entity: Entity;
  key: string;
  field: string;
  /** The value that was kept (the newer one). */
  kept: unknown;
  /** The value that lost, kept here so it isn't lost. */
  other: unknown;
  otherNode: string;
  time: number;
}

const LAB_FIELDS = ["name", "description", "view"] as const;
const COLLECTIONS: [Entity, "devices" | "links" | "notes"][] = [
  ["device", "devices"],
  ["link", "links"],
  ["note", "notes"],
];
export const DELETED = "_deleted";

/** Lab state as fields: "entity:key:field" -> JSON string. */
export type Fields = Map<string, string>;

export const fieldKey = (entity: Entity, key: string, field: string) => `${entity}:${key}:${field}`;

export function toFields(p: ProjectFile): Fields {
  const f: Fields = new Map();
  for (const k of LAB_FIELDS) if (p[k] !== undefined) f.set(fieldKey("lab", "", k), JSON.stringify(p[k]));
  for (const [entity, coll] of COLLECTIONS) {
    for (const rec of p[coll] as unknown as Record<string, unknown>[]) {
      const id = String(rec.id);
      for (const [k, v] of Object.entries(rec)) if (k !== "id" && v !== undefined) f.set(fieldKey(entity, id, k), JSON.stringify(v));
    }
  }
  return f;
}

/** Rebuilds a lab from fields. Records with a tombstone are left out. */
export function fromFields(f: Fields, base: Pick<ProjectFile, "created" | "modified"> & Partial<ProjectFile>): ProjectFile {
  const p: ProjectFile = { format: "openpacketlab", version: 1, name: "Untitled Lab", devices: [], links: [], notes: [], ...base } as ProjectFile;
  const recs = new Map<string, Record<string, unknown>>();
  const order: string[] = [];
  for (const [k, v] of f) {
    const [entity, key, field] = splitKey(k);
    const value = JSON.parse(v);
    if (entity === "lab") {
      (p as unknown as Record<string, unknown>)[field] = value;
      continue;
    }
    const rk = `${entity}:${key}`;
    if (!recs.has(rk)) {
      recs.set(rk, { id: key });
      order.push(rk);
    }
    recs.get(rk)![field] = value;
  }
  for (const [entity, coll] of COLLECTIONS) {
    p[coll] = order
      .filter((rk) => rk.startsWith(entity + ":"))
      .map((rk) => recs.get(rk)!)
      .filter((r) => !r[DELETED]) as never;
  }
  return p;
}

function splitKey(k: string): [Entity, string, string] {
  const i = k.indexOf(":");
  const j = k.lastIndexOf(":");
  return [k.slice(0, i) as Entity, k.slice(i + 1, j), k.slice(j + 1)];
}

/** The operations that turn `before` into `after`. */
export function diff(lab: string, before: Fields, after: Fields, next: () => string, node: string, newId: () => string): Op[] {
  const ops: Op[] = [];
  const add = (entity: Entity, key: string, field: string, value: unknown) =>
    ops.push({ id: newId(), lab, entity, key, field, value, hlc: next(), node });
  for (const [k, v] of after) {
    if (before.get(k) !== v) {
      const [e, key, field] = splitKey(k);
      add(e, key, field, JSON.parse(v));
    }
  }
  // Removed records get a tombstone; removed fields of kept records become null.
  const gone = new Set<string>();
  for (const k of before.keys()) {
    if (after.has(k)) continue;
    const [e, key, field] = splitKey(k);
    if (e === "lab") {
      add(e, key, field, null);
      continue;
    }
    const stillThere = [...after.keys()].some((a) => a.startsWith(`${e}:${key}:`));
    if (stillThere) add(e, key, field, null);
    else if (!gone.has(`${e}:${key}`) && before.get(fieldKey(e, key, DELETED)) !== "true") {
      gone.add(`${e}:${key}`);
      add(e, key, DELETED, true);
    }
  }
  return ops;
}

export interface MergeState {
  fields: Fields;
  /** The clock of the last write to each field. */
  clocks: Map<string, string>;
}

/**
 * Applies operations (local or remote, in any order, any number of times). Returns conflicts:
 * fields where a concurrent write from another device lost to a newer one, when `pending` (our
 * unsynced writes) shows we changed the same field.
 */
export function apply(state: MergeState, ops: Op[], pending: Map<string, Op> = new Map()): Conflict[] {
  const conflicts: Conflict[] = [];
  for (const op of ops) {
    const k = fieldKey(op.entity, op.key, op.field);
    const cur = state.clocks.get(k);
    const value = JSON.stringify(op.value ?? null);
    const mine = pending.get(k);
    if (cur && cur >= op.hlc) {
      // Older (or the same) write: ours wins. Keep theirs if it was a real concurrent change.
      if (mine && mine.node !== op.node && cur !== op.hlc && value !== state.fields.get(k) && op.field !== DELETED)
        conflicts.push(conflict(op, JSON.parse(state.fields.get(k) ?? "null"), op.value, op.node));
      continue;
    }
    if (mine && mine.node !== op.node && value !== JSON.stringify(mine.value ?? null) && op.field !== DELETED)
      conflicts.push(conflict(op, op.value, mine.value, mine.node));
    state.clocks.set(k, op.hlc);
    // A delete older than an edit of the same record doesn't remove it (the edit isn't lost).
    if (op.field === DELETED && op.value === true) {
      const prefix = `${op.entity}:${op.key}:`;
      const newerEdit = [...state.clocks].some(([ck, c]) => ck.startsWith(prefix) && ck !== k && c > op.hlc);
      if (newerEdit) {
        state.fields.delete(k);
        continue;
      }
    }
    if (op.value === null || op.value === undefined) state.fields.delete(k);
    else state.fields.set(k, value);
    // An edit newer than a delete brings the record back (the edit isn't lost).
    if (op.field !== DELETED && op.value !== null && op.entity !== "lab") {
      const dk = fieldKey(op.entity, op.key, DELETED);
      if (state.fields.get(dk) === "true" && (state.clocks.get(dk) ?? "") < op.hlc) state.fields.delete(dk);
    }
  }
  return conflicts;
}

function conflict(op: Op, kept: unknown, other: unknown, otherNode: string): Conflict {
  return { id: `${op.id}:c`, lab: op.lab, entity: op.entity, key: op.key, field: op.field, kept, other, otherNode, time: Date.now() };
}
