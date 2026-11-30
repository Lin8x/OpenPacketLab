import type { Lesson, Module } from "./types";
import { foundations } from "./content/foundations";
import { addressing } from "./content/addressing";
import { switching } from "./content/switching";
import { routing } from "./content/routing";
import { services } from "./content/services";
import { wireless } from "./content/wireless";
import { security } from "./content/security";
import { operations } from "./content/operations";
import { troubleshooting } from "./content/troubleshooting";

export type { Lesson, Module } from "./types";

export const MODULES: Module[] = [foundations, addressing, switching, routing, services, wireless, security, operations, troubleshooting];

export const LESSONS = new Map<string, Lesson>(MODULES.flatMap((m) => m.lessons.map((l) => [l.id, l] as [string, Lesson])));

export function moduleOf(lessonId: string): Module | undefined {
  return MODULES.find((m) => m.lessons.some((l) => l.id === lessonId));
}

/** Lessons in reading order, for next/previous navigation. */
export const ORDER: string[] = MODULES.flatMap((m) => m.lessons.map((l) => l.id));

/** Plain text of a lesson, for search. */
export function lessonText(l: Lesson): string {
  const parts: string[] = [l.title, l.summary, ...(l.objectives ?? [])];
  for (const b of l.blocks) {
    if (b.t === "p" || b.t === "h" || b.t === "callout" || b.t === "code") parts.push(b.text);
    else if (b.t === "list") parts.push(...b.items);
    else if (b.t === "table") parts.push(...b.head, ...b.rows.flat());
    else if (b.t === "diagram" && b.caption) parts.push(b.caption);
  }
  for (const t of l.terms ?? []) parts.push(t.term, t.def);
  return parts.join(" ").toLowerCase();
}
