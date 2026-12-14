<script lang="ts">
  // A bottom sheet for the phone layout: slides up from the bottom edge, closes
  // with a tap outside, the close button or a swipe down on the grabber.
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";

  let { title, onclose, children, tall = false }: { title: string; onclose: () => void; children: Snippet; tall?: boolean } = $props();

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

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="msheet-scrim" onclick={onclose}></div>
<div class="msheet" class:tall class:dragging={start !== null} style:transform={offset ? `translateY(${offset}px)` : undefined} role="dialog" aria-modal="true" aria-label={title}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="grab" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
    <span class="handle"></span>
    <div class="head">
      <b>{title}</b>
      <button class="btn plain icon" aria-label="Close" onclick={onclose}><Icon name="close" size={16} /></button>
    </div>
  </div>
  <div class="msheet-body">{@render children()}</div>
</div>

<style>
  .msheet-scrim {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.22);
    z-index: 900;
    animation: fade 0.18s;
  }
  .msheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 901;
    width: 100%;
    max-width: 720px;
    margin: 0 auto;
    max-height: min(72%, calc(100% - var(--safe-top) - 40px));
    display: flex;
    flex-direction: column;
    background: var(--surface-solid);
    border-radius: 16px 16px 0 0;
    box-shadow: 0 -8px 40px rgba(0, 0, 0, 0.22);
    padding-left: var(--safe-left);
    padding-right: var(--safe-right);
    animation: rise 0.24s cubic-bezier(0.2, 0.9, 0.3, 1);
    transition: transform 0.2s;
  }
  .msheet.tall {
    height: min(72%, calc(100% - var(--safe-top) - 40px));
  }
  .msheet.dragging {
    transition: none;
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
  .msheet-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: auto;
    padding-bottom: var(--safe-bottom);
  }
  @keyframes rise {
    from {
      transform: translateY(100%);
    }
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
</style>
