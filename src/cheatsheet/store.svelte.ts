// Open/close state for the cheatsheet window, shared with other features
// (the Learn section links to entries by id).

import { entry, type Platform } from "./index";

export interface CheatPreset {
  platform?: Platform | "all";
  device?: "router" | "switch" | "all";
}

export const cheatsheet = $state<{ open: boolean; id: string | null; preset: CheatPreset | null }>({ open: false, id: null, preset: null });

/** Opens the cheatsheet, optionally at an entry or with filters preset (e.g. from a switch's CLI). */
export function openCheatsheet(id?: string, preset?: CheatPreset) {
  cheatsheet.id = id && entry(id) ? entry(id)!.id : preset ? null : cheatsheet.id;
  cheatsheet.preset = preset ?? null;
  cheatsheet.open = true;
}

export function closeCheatsheet() {
  cheatsheet.open = false;
}

export function cheatsheetHas(id: string): boolean {
  return !!entry(id);
}

/** Set by the Learn section so entries can link to lessons. */
export const lessonLinks: { open: null | ((id: string) => void); title: null | ((id: string) => string | undefined) } = { open: null, title: null };
