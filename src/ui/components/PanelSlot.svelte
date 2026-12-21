<script lang="ts">
  // Holds the device library or the inspector in whatever form the window gives
  // it: a side panel next to the canvas, or a bottom sheet in the phone layout
  // (slides up, closes with a tap outside, the close button or a swipe down).
  //
  // The panel stays mounted in every form and when closed, so a layout change
  // keeps its scroll position, open sections and anything being typed.
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";

  let {
    name,
    title,
    side,
    sheet,
    open,
    onclose,
    children,
  }: { name: string; title: string; side: "left" | "right"; sheet: boolean; open: boolean; onclose: () => void; children: Snippet } = $props();

  // Scroll positions survive layout changes. A panel that gets taller or
  // wider can briefly have nothing to scroll, and the browser then drops its
  // position; remember where the person left each scroller, and put it back
  // once there is room again. Scrolls during a resize are the browser's, not theirs.
  let el: HTMLDivElement | undefined = $state();
  $effect(() => {
    if (!el) return;
    const wanted = new Map<Element, number>();
    let resizing = 0;
    const onResize = () => (resizing = performance.now());
    const onScroll = (e: Event) => {
      const t = e.target as Element;
      // The browser clamps a scroller to its new end when it shrinks; that is not a choice to remember.
      const clamped = t.scrollTop >= t.scrollHeight - t.clientHeight - 1;
      if (clamped && (performance.now() - resizing < 400 || document.documentElement.hasAttribute("data-relayout"))) return;
      wanted.set(t, t.scrollTop);
    };
    const restore = () => {
      for (const [t, top] of wanted) if (t.isConnected && Math.abs(t.scrollTop - top) > 1 && t.scrollHeight - t.clientHeight >= top) t.scrollTop = top;
    };
    const ro = new ResizeObserver(() => requestAnimationFrame(restore));
    ro.observe(el);
    for (const c of el.querySelectorAll(".scroll, .body")) ro.observe(c);
    window.addEventListener("resize", onResize);
    el.addEventListener("scroll", onScroll, true);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", onResize);
      el?.removeEventListener("scroll", onScroll, true);
    };
  });

  let offset = $state(0);
  let start = $state<number | null>(null);

  function down(e: PointerEvent) {
    if ((e.target as HTMLElement).closest("button")) return;
    start = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (start === null) return;
    offset = Math.max(0, e.clientY - start);
  }
  function up() {
    if (start === null) return;
    start = null;
    if (offset > 80) onclose();
    offset = 0;
  }
</script>

{#if sheet && open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="scrim" onclick={onclose}></div>
{/if}
<div
  bind:this={el}
  class="slot {side}"
  class:sheet
  class:open
  class:dragging={start !== null}
  data-panel={name}
  style:transform={offset ? `translateY(${offset}px)` : undefined}
  role={sheet ? "dialog" : undefined}
  aria-modal={sheet && open ? "true" : undefined}
  aria-label={sheet ? title : undefined}
  aria-hidden={open ? undefined : "true"}
  inert={!open}
>
  {#if sheet}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="grab" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
      <span class="handle"></span>
      <div class="head">
        <b>{title}</b>
        <button class="btn plain icon" aria-label="Close" onclick={onclose}><Icon name="close" size={16} /></button>
      </div>
    </div>
  {/if}
  <div class="slot-body">{@render children()}</div>
</div>

<style>
  /* Side panel: slides open by width, so the canvas beside it eases over. */
  .slot {
    flex: none;
    display: flex;
    min-height: 0;
    overflow: hidden;
    width: var(--panel-w);
    transition:
      width 0.22s cubic-bezier(0.2, 0.9, 0.3, 1),
      visibility 0.22s;
  }
  .slot.left {
    --panel-w: var(--library-w, 250px);
  }
  .slot.right {
    --panel-w: var(--inspector-w, 290px);
  }
  .slot:not(.open) {
    width: 0;
    visibility: hidden;
  }
  .slot-body {
    flex: 1;
    min-width: var(--panel-w);
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .slot-body > :global(*) {
    flex: 1;
    min-height: 0;
  }

  /* Bottom sheet (phone layout). */
  .scrim {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.22);
    z-index: 900;
    animation: fade 0.18s;
  }
  .slot.sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 901;
    width: 100%;
    max-width: 720px;
    margin: 0 auto;
    height: min(72%, calc(100% - var(--safe-top) - 40px));
    flex-direction: column;
    background: var(--surface-solid);
    border-radius: 16px 16px 0 0;
    box-shadow: 0 -8px 40px rgba(0, 0, 0, 0.22);
    padding-left: var(--safe-left);
    padding-right: var(--safe-right);
    transition:
      transform 0.24s cubic-bezier(0.2, 0.9, 0.3, 1),
      visibility 0.24s;
  }
  .slot.sheet:not(.open) {
    width: 100%;
    transform: translateY(110%);
    box-shadow: none;
  }
  .slot.sheet.dragging {
    transition: none;
  }
  .sheet .slot-body {
    min-width: 0;
    overflow: auto;
    padding-bottom: var(--safe-bottom);
  }
  .grab {
    flex: none;
    touch-action: none;
    padding-top: 6px;
  }
  .handle {
    display: block;
    width: 36px;
    height: 5px;
    border-radius: 3px;
    background: var(--fill-strong);
    margin: 0 auto 2px;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 8px 0 16px;
    min-height: 40px;
  }
  .head b {
    font: 600 16px var(--font-display);
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
</style>
