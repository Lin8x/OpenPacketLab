// Command cheatsheet: every entry, plus search.

import { IOS } from "./ios";
import { WINDOWS, LINUX, MACOS } from "./hosts";
import type { Entry, Platform } from "./types";

export * from "./types";

export const ENTRIES: Entry[] = [...IOS, ...WINDOWS, ...LINUX, ...MACOS];

const byId = new Map(ENTRIES.map((e) => [e.id, e]));

export function entry(id: string): Entry | undefined {
  return byId.get(id);
}

export function categories(platform: Platform | "all"): string[] {
  const out: string[] = [];
  for (const e of ENTRIES) if ((platform === "all" || e.platform === platform) && !out.includes(e.category)) out.push(e.category);
  return out;
}

export interface Filter {
  q?: string;
  platform?: Platform | "all";
  device?: "router" | "switch" | "all";
  category?: string | null;
  simOnly?: boolean;
  exam?: "Net+" | "CCNA" | "all";
}

/** Matches every word of the query against the entry's text; ranks syntax and title hits first. */
export function search(f: Filter): Entry[] {
  const words = (f.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const scored: [Entry, number][] = [];
  for (const e of ENTRIES) {
    if (f.platform && f.platform !== "all" && e.platform !== f.platform) continue;
    if (f.device && f.device !== "all" && e.platform === "ios" && e.device !== "both" && e.device !== f.device) continue;
    if (f.category && e.category !== f.category) continue;
    if (f.simOnly && !e.sim) continue;
    if (f.exam && f.exam !== "all" && !e.exam?.includes(f.exam)) continue;
    let score = 0;
    if (words.length) {
      const head = `${e.syntax} ${e.title} ${(e.aliases ?? []).join(" ")} ${e.id}`.toLowerCase();
      const body = `${e.summary} ${e.explain} ${e.category} ${e.example} ${(e.fields ?? []).flat().join(" ")} ${(e.tips ?? []).join(" ")}`.toLowerCase();
      let ok = true;
      for (const w of words) {
        if (head.includes(w)) score += head.startsWith(w) ? 6 : 3;
        else if (body.includes(w)) score += 1;
        else ok = false;
      }
      if (!ok) continue;
    }
    scored.push([e, score]);
  }
  if (words.length) scored.sort((a, b) => b[1] - a[1]);
  return scored.map(([e]) => e);
}
