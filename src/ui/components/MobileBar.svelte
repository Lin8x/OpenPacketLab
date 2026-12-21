<script lang="ts">
  // The tools bar outside the wide layout: along the bottom in the phone layout,
  // where a thumb can reach it, or as a side rail on medium and short windows.
  // Holds the device library, the canvas tools and the inspector.
  import { app, type Tool } from "../state.svelte";
  import { panelOpen, togglePanel } from "../layout.svelte";

  let { rail = false }: { rail?: boolean } = $props();
  import Icon from "./Icon.svelte";

  const tools: { id: Tool; icon: string; label: string }[] = [
    { id: "select", icon: "cursor", label: "Select" },
    { id: "connect", icon: "cable", label: "Connect" },
    { id: "pdu", icon: "envelope", label: "Ping" },
    { id: "note", icon: "note", label: "Note" },
    { id: "area", icon: "layers", label: "Area" },
    { id: "delete", icon: "trash", label: "Delete" },
  ];

  function pick(t: Tool) {
    app.tool = t;
    app.pendingConnect = null;
    app.pendingPdu = null;
    app.placing = null;
  }
</script>

<nav class="mbar" class:rail aria-label="Tools">
  <button class="add" class:on={panelOpen("library") || !!app.placing} aria-label="Add a device" title="Add a device" onclick={() => togglePanel("library")}>
    <span class="plus"><Icon name="plus" size={18} stroke={2.4} /></span><span class="l">Add</span>
  </button>
  {#each tools as t}
    <button class:on={app.tool === t.id && !app.placing} aria-pressed={app.tool === t.id} aria-label={t.label} title={t.label} onclick={() => pick(t.id)}>
      <Icon name={t.icon} size={21} /><span class="l">{t.label}</span>
    </button>
  {/each}
  <button class:on={panelOpen("inspector")} aria-label="Details" title="Details" onclick={() => togglePanel("inspector")}>
    <Icon name="info" size={21} /><span class="l">Details</span>
  </button>
</nav>

<style>
  .mbar {
    flex: none;
    display: flex;
    align-items: stretch;
    justify-content: space-around;
    padding: 4px max(4px, var(--safe-left)) max(4px, var(--safe-bottom)) max(4px, var(--safe-right));
    background: var(--surface);
    backdrop-filter: saturate(180%) blur(20px);
    -webkit-backdrop-filter: saturate(180%) blur(20px);
    border-top: 0.5px solid var(--separator);
    z-index: 20;
  }
  button {
    all: unset;
    flex: 1 1 0;
    min-width: 0;
    min-height: 46px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    border-radius: 10px;
    color: var(--secondary);
    -webkit-tap-highlight-color: transparent;
  }
  button.on {
    color: var(--accent);
  }
  button:active {
    background: var(--fill);
  }
  .l {
    font-size: 10px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }
  .plus {
    width: 26px;
    height: 21px;
    border-radius: 7px;
    display: grid;
    place-items: center;
    background: var(--accent);
    color: #fff;
  }
  .add.on .plus {
    background: var(--accent-hover);
  }
  /* Side rail: a column at the left edge, clear of the notch when held sideways.
     Scrolls when the window is too short for every button. */
  .mbar.rail {
    flex-direction: column;
    justify-content: flex-start;
    gap: 2px;
    width: 64px;
    box-sizing: content-box;
    padding: 6px 4px max(6px, var(--safe-bottom)) max(4px, var(--safe-left));
    border-top: none;
    border-right: 0.5px solid var(--separator);
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
  }
  .rail button {
    flex: none;
    min-height: 50px;
  }
  .rail .add {
    margin-bottom: 4px;
  }
  /* Short windows: icons only, so all eight fit. */
  :global(html[data-height="short"]) .rail button,
  :global(html[data-height="very-short"]) .rail button {
    min-height: 40px;
  }
  :global(html[data-height="short"]) .rail .l,
  :global(html[data-height="very-short"]) .rail .l {
    display: none;
  }
  :global(html[data-height="short"]) .mbar.rail,
  :global(html[data-height="very-short"]) .mbar.rail {
    width: 48px;
  }
</style>
