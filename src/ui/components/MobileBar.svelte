<script lang="ts">
  // The phone layout's bottom bar: the device library, the canvas tools and the
  // inspector, where a thumb can reach them.
  import { app, type Tool } from "../state.svelte";
  import { layout } from "../layout.svelte";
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

<nav class="mbar" aria-label="Tools">
  <button class="add" class:on={layout.panel === "library" || !!app.placing} aria-label="Add a device" onclick={() => layout.toggle("library")}>
    <span class="plus"><Icon name="plus" size={18} stroke={2.4} /></span><span class="l">Add</span>
  </button>
  {#each tools as t}
    <button class:on={app.tool === t.id && !app.placing} aria-pressed={app.tool === t.id} onclick={() => pick(t.id)}>
      <Icon name={t.icon} size={21} /><span class="l">{t.label}</span>
    </button>
  {/each}
  <button class:on={layout.panel === "inspector"} aria-label="Details" onclick={() => layout.toggle("inspector")}>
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
</style>
