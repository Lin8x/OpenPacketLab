// The one place that says at which window sizes the layout changes. Every
// screen switches at these sizes: layout.svelte.ts reads the window against
// them and writes the result to <html data-*> attributes, and component CSS
// keys off those attributes instead of its own media queries.
//
// The layout follows the space the app has (width and height, in CSS px, which
// match dp/pt), never the kind of device. A desktop window dragged narrow gets
// the phone layout; a phone held sideways gets the short layout.

export const BREAKPOINTS = {
  /** Width: under this is narrow (phones in portrait, narrow windows). */
  medium: 600,
  /** Width: from here there is room for the device library and the inspector beside the canvas. */
  wide: 840,
  /** Width: from here toolbar buttons keep their labels. */
  large: 1200,
  /** Width: ultrawide monitors and TVs. More panes; text stays at a readable width. */
  veryWide: 1600,
  /** Height: under this, navigation moves to the side and the toolbar shrinks. */
  short: 480,
  /** Height: under this (split screen top and bottom), secondary panels and decorations hide. */
  veryShort: 360,
  /** Width / height at or under this (9:16 is 0.5625) counts as phone-shaped, up to the wide width. */
  tallAspect: 0.625,
  /** Longest comfortable line of text in long-form screens (Learn, sheets) on very wide windows. */
  readable: 760,
} as const;

/** The six window shapes, each with its own arrangement. */
export type Shape = "narrow-tall" | "medium" | "wide" | "very-wide" | "short-wide" | "very-short";
export type WidthClass = "compact" | "medium" | "expanded" | "large" | "extra";
export type HeightClass = "regular" | "short" | "very-short";

export interface Layout {
  shape: Shape;
  width: WidthClass;
  height: HeightClass;
  /** Where navigation and tools live: a bottom bar (phones), a side rail, or the toolbar. */
  nav: "bottom" | "rail" | "toolbar";
  /** How the device library and inspector show: bottom sheets, one side panel at a time, or both side panels. */
  panels: "sheet" | "single" | "both";
}

export const SHAPES: { shape: Shape; label: string; width: number; height: number }[] = [
  { shape: "narrow-tall", label: "Narrow and tall", width: 390, height: 844 },
  { shape: "medium", label: "Medium", width: 744, height: 1000 },
  { shape: "wide", label: "Wide", width: 1280, height: 800 },
  { shape: "very-wide", label: "Very wide", width: 2560, height: 1080 },
  { shape: "short-wide", label: "Short and wide", width: 844, height: 390 },
  { shape: "very-short", label: "Very short", width: 1024, height: 330 },
];

export function widthClass(w: number): WidthClass {
  const b = BREAKPOINTS;
  return w < b.medium ? "compact" : w < b.wide ? "medium" : w < b.large ? "expanded" : w < b.veryWide ? "large" : "extra";
}

export function heightClass(h: number): HeightClass {
  return h < BREAKPOINTS.veryShort ? "very-short" : h < BREAKPOINTS.short ? "short" : "regular";
}

/** Picks the layout for a window of `w` by `h` CSS pixels. */
export function classify(w: number, h: number): Layout {
  const b = BREAKPOINTS;
  const width = widthClass(w);
  const height = heightClass(h);
  let shape: Shape;
  if (height === "very-short" && w >= h) shape = "very-short";
  else if (height !== "regular" && w >= h) shape = "short-wide";
  else if (w < b.medium || (w < b.wide && w / Math.max(1, h) <= b.tallAspect)) shape = "narrow-tall";
  else if (w < b.wide) shape = "medium";
  else if (w < b.veryWide) shape = "wide";
  else shape = "very-wide";

  const nav = shape === "narrow-tall" ? "bottom" : shape === "wide" || shape === "very-wide" ? "toolbar" : "rail";
  // Both side panels only where the canvas still gets most of the width: the
  // side rail takes room of its own, so rail layouts need a large window for both.
  const panels = shape === "narrow-tall" ? "sheet" : w < b.wide || (nav === "rail" && w < b.large) ? "single" : "both";
  return { shape, width, height, nav, panels };
}
