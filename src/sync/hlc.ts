// Hybrid logical clock: wall-clock time plus a counter and the device ID, so every change gets a
// unique timestamp that sorts the same way on every device, even when clocks disagree.
// Encoded as a fixed-width string ("000001795997356092-0000-<node>") so plain string comparison
// orders them.

export interface Hlc {
  wall: number;
  count: number;
  node: string;
}

/** How far ahead of our clock a remote timestamp may be before we stop following it. */
export const MAX_DRIFT_MS = 24 * 60 * 60 * 1000;

export function encode(h: Hlc): string {
  return `${String(h.wall).padStart(15, "0")}-${String(h.count).padStart(4, "0")}-${h.node}`;
}

export function decode(s: string): Hlc {
  const [wall, count, ...node] = s.split("-");
  return { wall: Number(wall), count: Number(count), node: node.join("-") };
}

export class Clock {
  private last: Hlc;
  constructor(
    readonly node: string,
    last?: string | null,
    private now: () => number = Date.now,
  ) {
    this.last = last ? decode(last) : { wall: 0, count: 0, node };
  }

  /** A timestamp for a local change. */
  tick(): string {
    const wall = Math.max(this.now(), this.last.wall);
    this.last = { wall, count: wall === this.last.wall ? this.last.count + 1 : 0, node: this.node };
    return encode(this.last);
  }

  /** Moves the clock past a timestamp received from another device. */
  receive(remote: string) {
    const r = decode(remote);
    const now = this.now();
    // A device whose clock is far in the future would drag everyone along; don't follow it.
    if (r.wall > now + MAX_DRIFT_MS) return;
    const wall = Math.max(now, this.last.wall, r.wall);
    let count = 0;
    if (wall === this.last.wall && wall === r.wall) count = Math.max(this.last.count, r.count) + 1;
    else if (wall === this.last.wall) count = this.last.count + 1;
    else if (wall === r.wall) count = r.count + 1;
    this.last = { wall, count, node: this.node };
  }

  get current(): string {
    return encode(this.last);
  }
}
