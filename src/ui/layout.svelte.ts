// Screen size and input type, so the UI can switch to a phone layout.
//
// "compact" is a phone: a narrow window, or a touch screen that is narrow (a
// tablet held upright) or short (a phone held sideways). There the library and inspector become bottom sheets,
// the tools move to a bar at the bottom and windows fill the screen. Wider
// tablets keep the desktop layout with larger touch targets ("coarse").

export const COMPACT_QUERY = "(max-width: 760px), (pointer: coarse) and (max-width: 1023px), (pointer: coarse) and (max-height: 520px)";
const COARSE_QUERY = "(pointer: coarse)";

type Panel = null | "library" | "inspector";

class Layout {
  compact = $state(false);
  coarse = $state(false);
  /** The bottom sheet open in the phone layout. */
  panel = $state<Panel>(null);

  constructor() {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const c = window.matchMedia(COMPACT_QUERY);
    const t = window.matchMedia(COARSE_QUERY);
    const apply = () => {
      this.compact = c.matches;
      this.coarse = t.matches;
      if (!this.compact) this.panel = null;
    };
    apply();
    c.addEventListener("change", apply);
    t.addEventListener("change", apply);

    // iOS lays the on-screen keyboard over the page instead of resizing it, so
    // full-screen views (a device's terminal) read its height from --keyboard.
    const vv = window.visualViewport;
    if (vv) {
      const kb = () => {
        const h = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
        document.documentElement.style.setProperty("--keyboard", `${h}px`);
      };
      vv.addEventListener("resize", kb);
      vv.addEventListener("scroll", kb);
      kb();
    }
  }

  toggle(p: Exclude<Panel, null>) {
    this.panel = this.panel === p ? null : p;
  }
}

export const layout = new Layout();

/** The canvas area left once the side panels (and the lab guide, when `guide`) are taken off the window, for zoom to fit. */
export function canvasSize(guide = false) {
  if (typeof window === "undefined") return { width: 800, height: 600 };
  const H = window.innerHeight;
  // Phones: the guide sits over the bottom of the canvas instead of the right.
  if (layout.compact) return { width: window.innerWidth - 24, height: H - 180 - (guide ? Math.min(H * 0.42, 360) : 0) };
  return { width: window.innerWidth - 560 - (guide ? 340 : 0), height: H - 200 };
}

/** A short buzz for long presses, where the device supports it. */
export function haptic() {
  try {
    navigator.vibrate?.(12);
  } catch {
    // Not supported.
  }
}
