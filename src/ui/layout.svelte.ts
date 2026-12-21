// Window size and input type, so every screen can pick its arrangement.
//
// The layout follows the window, not the device: the shape comes from the space
// the app has (see breakpoints.ts), read live on every resize. "compact" is the
// phone layout (bottom bar, bottom sheets, full-screen windows), used for any
// narrow, tall window. "rail" puts the tools in a side rail (medium windows,
// short windows). "coarse" only says the pointer is a finger, for hit areas.
//
// The result is also written to <html>: data-shape, data-width, data-height,
// data-nav and data-panels, plus data-touch for larger touch targets. CSS keys
// off those, so every screen switches at the same sizes.

import { app } from "./state.svelte";
import { classify, type HeightClass, type Shape, type WidthClass, type Layout as Arrangement } from "./breakpoints";

const COARSE_QUERY = "(pointer: coarse)";

type Panel = null | "library" | "inspector";

function editing() {
  const a = typeof document !== "undefined" ? document.activeElement : null;
  return !!a && (a.matches("input, textarea, select, [contenteditable]") || !!a.closest(".terminal"));
}

class Layout {
  shape = $state<Shape>("wide");
  width = $state<WidthClass>("large");
  height = $state<HeightClass>("regular");
  nav = $state<Arrangement["nav"]>("toolbar");
  panels = $state<Arrangement["panels"]>("both");
  /** The phone layout: bottom bar, bottom sheets, full-screen windows. */
  compact = $derived(this.nav === "bottom");
  /** Tools in a side rail; the library and inspector share one side panel when the window is narrow. */
  rail = $derived(this.nav === "rail");
  short = $derived(this.height !== "regular");
  veryShort = $derived(this.height === "very-short");
  coarse = $state(false);
  /** The window's size in CSS px, live. */
  vw = $state(1280);
  vh = $state(800);
  /** The panel open as a bottom sheet (phone layout) or the one side panel (medium windows). */
  panel = $state<Panel>(null);

  constructor() {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const t = window.matchMedia(COARSE_QUERY);
    const html = document.documentElement;
    let lastW = 0;
    let lastH = 0;
    let settle = 0;
    const apply = () => {
      const w = window.innerWidth;
      let h = window.innerHeight;
      // An on-screen keyboard that resizes the window (Android) is not a new
      // window shape: keep the layout while typing instead of jumping to "short".
      if (lastW && w === lastW && h < lastH - 120 && editing()) h = lastH;
      else lastH = h;
      lastW = w;
      const next = classify(w, h);
      const changed = next.shape !== this.shape || next.panels !== this.panels;
      this.coarse = t.matches;
      if (changed && this.applied) {
        // A short, gentle settle animation; none with Reduce motion (styles.css).
        html.setAttribute("data-relayout", "");
        clearTimeout(settle);
        settle = window.setTimeout(() => html.removeAttribute("data-relayout"), 320);
      }
      this.vw = w;
      this.vh = h;
      this.shape = next.shape;
      this.width = next.width;
      this.height = next.height;
      this.nav = next.nav;
      this.panels = next.panels;
      this.applied = true;
      html.dataset.shape = next.shape;
      html.dataset.width = next.width;
      html.dataset.height = next.height;
      html.dataset.nav = next.nav;
      html.dataset.panels = next.panels;
      html.toggleAttribute("data-touch", t.matches || next.nav === "bottom");
    };
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    t.addEventListener("change", apply);

    // Safe areas: CSS env(safe-area-inset-*) covers iOS and recent Android
    // WebViews. The Android app also reports its system bar, cutout and
    // keyboard insets itself (opl-native plugin), for WebViews that report none.
    const root = document.documentElement.style;
    let vvKeyboard = 0;
    let nativeKeyboard = 0;
    const keyboard = () => {
      const h = Math.max(vvKeyboard, nativeKeyboard);
      root.setProperty("--keyboard", `${h}px`);
      document.documentElement.toggleAttribute("data-keyboard", h > 60);
    };
    type Insets = { top: number; right: number; bottom: number; left: number; keyboard: number };
    const native = (i: Insets) => {
      for (const side of ["top", "right", "bottom", "left"] as const) root.setProperty(`--native-safe-${side}`, `${Math.round(i[side] || 0)}px`);
      nativeKeyboard = Math.round(i.keyboard || 0);
      keyboard();
    };
    const w = window as unknown as { __oplInsets?: (i: Insets) => void; OplInsets?: { get(): string } };
    w.__oplInsets = native;
    try {
      const now = w.OplInsets?.get();
      if (now) native(JSON.parse(now));
    } catch {
      // No native insets (web, desktop, iOS).
    }

    // iOS lays the on-screen keyboard over the page instead of resizing it, so
    // full-screen views (a device's terminal) read its height from --keyboard.
    const vv = window.visualViewport;
    if (vv) {
      const measure = () => {
        vvKeyboard = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
        keyboard();
      };
      vv.addEventListener("resize", measure);
      vv.addEventListener("scroll", measure);
      measure();
    }
  }

  private applied = false;

  toggle(p: Exclude<Panel, null>) {
    this.panel = this.panel === p ? null : p;
  }
}

export const layout = new Layout();

/** Whether the device library or the inspector shows, in whichever form the layout gives it. */
export function panelOpen(p: Exclude<Panel, null>) {
  if (layout.panels === "both") return p === "library" ? app.showLibrary : app.showInspector;
  return layout.panel === p;
}

/** Opens or closes the device library or the inspector, as a side panel or a bottom sheet. */
export function togglePanel(p: Exclude<Panel, null>, open = !panelOpen(p)) {
  if (layout.panels === "both") {
    if (p === "library") app.showLibrary = open;
    else app.showInspector = open;
  } else layout.panel = open ? p : layout.panel === p ? null : layout.panel;
}

/** For tests and the screen-size preview: the arrangement for a given window. */
export { classify };

/** The canvas area left for the topology (less the lab guide, when `guide`), for zoom to fit. */
export function canvasSize(guide = false) {
  if (typeof window === "undefined") return { width: 800, height: 600 };
  const el = document.querySelector<HTMLElement>('[aria-label="Topology canvas"]');
  let width = (el?.clientWidth || window.innerWidth) - 24;
  let height = (el?.clientHeight || window.innerHeight - 120) - 24;
  // The guide sits over the bottom of the canvas on phones, over its right side elsewhere.
  if (guide && layout.compact) height -= Math.min(height * 0.45, 360);
  else if (guide && !layout.veryShort) width -= 340;
  return { width: Math.max(160, width), height: Math.max(120, height) };
}

/** A short buzz for long presses, where the device supports it. */
export function haptic() {
  try {
    navigator.vibrate?.(12);
  } catch {
    // Not supported.
  }
}
