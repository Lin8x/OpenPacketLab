<script lang="ts">
  import { app, type Tool } from "../state.svelte";
  import { isMac, isTauri, mod } from "../platform";
  import { saveProject, openProject, newProject, importFile, exportLab, exportAllLabs, exportConfigs } from "../actions";
  import Icon from "./Icon.svelte";
  import { updater } from "../../update/updater.svelte";
  import { backupManager } from "../../backup/manager.svelte";
  import { openCheatsheet } from "../../cheatsheet/store.svelte";
  import { openDesignReport } from "../../design/store.svelte";
  import { openLesson } from "../../learn/store.svelte";
  import { layout, togglePanel } from "../layout.svelte";

  const tools: { id: Tool; icon: string; label: string; key: string }[] = [
    { id: "select", icon: "cursor", label: "Select", key: "V" },
    { id: "connect", icon: "cable", label: "Connect", key: "C" },
    { id: "pdu", icon: "envelope", label: "Ping", key: "P" },
    { id: "note", icon: "note", label: "Note", key: "N" },
    { id: "area", icon: "layers", label: "Area", key: "A" },
    { id: "delete", icon: "trash", label: "Delete", key: "" },
  ];

  let menu = $state(false);
  const inset = isTauri && isMac;
</script>

<header class="toolbar" class:inset class:compact={layout.compact} class:rail={layout.rail} class:short={layout.short} data-tauri-drag-region>
  <div class="left" data-tauri-drag-region>
    <button class="btn plain icon desk panelbtn" title="Device library" aria-label="Toggle device library" onclick={() => togglePanel("library")}><Icon name="sidebar" /></button>
    <div class="title" data-tauri-drag-region>
      <button class="name" onclick={() => (app.sheet = "project")} title="Project info">{app.name}</button>
      <span class="sub" data-tauri-drag-region>{app.dirty ? "Edited" : app.filePath ? "Saved" : "Not saved"}</span>
    </div>
    <div class="menuwrap">
      <button class="btn plain icon" aria-label="File menu" title="File" onclick={() => (menu = !menu)}><Icon name="folder" />{#if layout.compact}<span class="fname">{app.dirty ? "• " : ""}{app.name}</span>{/if}</button>
      {#if menu}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="scrim" onclick={() => (menu = false)}></div>
        <div class="menu" role="menu">
          {#if layout.compact || layout.veryShort}
            <button role="menuitem" onclick={() => { menu = false; app.sheet = "project"; }}><span class="ttl">{app.name}<small>{app.dirty ? "Edited" : app.filePath ? "Saved" : "Not saved"}</small></span></button>
            <hr />
          {/if}
          <button role="menuitem" onclick={() => { menu = false; newProject(); }}>New Lab<kbd>{mod}N</kbd></button>
          <button role="menuitem" onclick={() => { menu = false; openProject(); }}>Open…<kbd>{mod}O</kbd></button>
          <button role="menuitem" onclick={() => { menu = false; app.sheet = "welcome"; }}>Sample Labs…</button>
          <button role="menuitem" onclick={() => { menu = false; openCheatsheet(); }}>Command Cheatsheet…</button>
          <button role="menuitem" onclick={() => { menu = false; openLesson(); }}>Learn Network+ and CCNA…</button>
          {#if layout.compact}
            <button role="menuitem" onclick={() => { menu = false; app.diagramMode = !app.diagramMode; }}>{app.diagramMode ? "Leave Diagram Mode" : "Diagram Mode"}</button>
          {/if}
          <hr />
          <button role="menuitem" onclick={() => { menu = false; saveProject(); }}>Save<kbd>{mod}S</kbd></button>
          <button role="menuitem" onclick={() => { menu = false; saveProject(true); }}>Save As…<kbd>⇧{mod}S</kbd></button>
          <button role="menuitem" onclick={() => { menu = false; app.sheet = "backups"; }}>Backups & Versions…</button>
          <hr />
          <button role="menuitem" onclick={() => { menu = false; importFile(); }}>Import…</button>
          <button role="menuitem" onclick={() => { menu = false; exportLab(); }}>Export Lab…</button>
          <button role="menuitem" onclick={() => { menu = false; exportAllLabs(); }}>Export All Labs…</button>
          <button role="menuitem" onclick={() => { menu = false; exportConfigs(); }}>Export Device Configs…</button>
          <button role="menuitem" onclick={() => { menu = false; app.sheet = "image"; }}>Export Image…<kbd>⇧{mod}E</kbd></button>
          <button role="menuitem" onclick={() => { menu = false; openDesignReport(); }}>Design Report…</button>
          <hr />
          <button role="menuitem" onclick={() => { menu = false; app.palette = true; }}>All Commands…<kbd>{mod}K</kbd></button>
          <button role="menuitem" onclick={() => { menu = false; app.sheet = "prefs"; }}>Settings…<kbd>{mod},</kbd></button>
          <button role="menuitem" onclick={() => { menu = false; app.sheet = "about"; }}>About and updates</button>
        </div>
      {/if}
    </div>
    <button class="btn plain icon" title="Undo ({mod}Z)" aria-label="Undo" disabled={!app.canUndo} onclick={() => app.undo()}><Icon name="undo" /></button>
    <button class="btn plain icon" title="Redo (⇧{mod}Z)" aria-label="Redo" disabled={!app.canRedo} onclick={() => app.redo()}><Icon name="redo" /></button>
  </div>

  {#if layout.nav === "toolbar"}<div class="mid" data-tauri-drag-region>
    <div class="segmented" role="toolbar" aria-label="Tools">
      {#each tools as t}
        <button class:on={app.tool === t.id} title="{t.label}{t.key ? ` (${t.key})` : ''}" aria-pressed={app.tool === t.id} onclick={() => { app.tool = t.id; app.pendingConnect = null; app.pendingPdu = null; }}>
          <Icon name={t.icon} size={16} /><span class="tl">{t.label}</span>
        </button>
      {/each}
    </div>
  </div>{/if}

  <div class="right" data-tauri-drag-region>
    {#if backupManager.failing.length}
      <button class="btn update failing" onclick={() => (app.sheet = "backups")} title="Backups to {backupManager.failing.map((d) => d.name).join(', ')} keep failing">
        <Icon name="warning" size={14} /><span class="ut">Backup failing</span>
      </button>
    {/if}
    {#if updater.available}
      <button class="btn update" onclick={() => (app.sheet = "about")} title="Version {updater.available.version} is available">
        <Icon name="download" size={14} /><span class="ut">{updater.status === "ready" ? "Update ready" : "Update available"}</span>
      </button>
    {/if}
    <button class="btn plain diagram" class:on={app.diagramMode} aria-pressed={app.diagramMode} onclick={() => (app.diagramMode = !app.diagramMode)} title="Diagram mode (D): a clean, labelled view for documentation and export"><Icon name="layers" size={16} /><span class="tl">Diagram</span></button>
    <button class="btn plain learn" onclick={() => openLesson()} title="Lessons for Network+ and CCNA"><Icon name="graduation" size={17} /><span class="tl">Learn</span></button>
    <div class="segmented mode" role="radiogroup" aria-label="Mode">
      <button class:on={app.mode === "realtime"} role="radio" aria-checked={app.mode === "realtime"} title="Realtime" onclick={() => app.setMode("realtime")}><Icon name="clock" size={15} /><span class="ml">Realtime</span></button>
      <button class:on={app.mode === "simulation"} role="radio" aria-checked={app.mode === "simulation"} title="Simulation" onclick={() => app.setMode("simulation")}><Icon name="play" size={15} /><span class="ml">Simulation</span></button>
    </div>
    <button class="btn plain icon cheat" title="Command cheatsheet" aria-label="Command cheatsheet" onclick={() => openCheatsheet()}><Icon name="terminal" /></button>
    <button class="btn plain icon desk" title="Search commands ({mod}K)" aria-label="Search commands" onclick={() => (app.palette = true)}><Icon name="search" /></button>
    <button class="btn plain icon desk panelbtn" title="Inspector" aria-label="Toggle inspector" onclick={() => togglePanel("inspector")}><Icon name="inspector" /></button>
  </div>
</header>

<style>
  .toolbar {
    min-height: var(--toolbar-h);
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 8px;
    padding: 0 10px;
    background: var(--surface);
    backdrop-filter: saturate(180%) blur(20px);
    -webkit-backdrop-filter: saturate(180%) blur(20px);
    border-bottom: 0.5px solid var(--separator);
    position: relative;
    z-index: 20;
  }
  .toolbar.inset {
    padding-left: 84px;
  }
  /* Phones and tablets: keep clear of the notch, status bar and rounded corners. */
  .toolbar {
    padding-top: var(--safe-top);
    padding-left: max(10px, var(--safe-left));
    padding-right: max(10px, var(--safe-right));
  }
  /* Left and right grow equally from zero so the tools stay centred when there
     is room, but never shrink below their contents, so nothing overlaps. */
  .left,
  .right {
    flex: 1 0 0;
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 44px;
  }
  .left {
    min-width: max-content;
  }
  .right {
    min-width: max-content;
  }
  .right {
    justify-content: flex-end;
    gap: 8px;
  }
  .title {
    display: flex;
    flex-direction: column;
    line-height: 1.15;
    margin: 0 8px 0 4px;
    min-width: 0;
  }
  .name {
    all: unset;
    font-weight: 600;
    font-size: 13px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 220px;
    cursor: default;
  }
  .sub {
    font-size: 11px;
    color: var(--secondary);
  }
  .menuwrap {
    position: relative;
  }
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 30;
  }
  .menu {
    position: absolute;
    top: 34px;
    left: 0;
    z-index: 31;
    min-width: 230px;
    padding: 5px;
    border-radius: 10px;
    background: var(--elevated);
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
  }
  .menu button {
    all: unset;
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 5px 10px;
    border-radius: 5px;
  }
  @media (hover: hover) {
    .menu button:hover {
      background: var(--accent);
      color: #fff;
    }
    .menu button:hover kbd {
      color: #fff;
      background: transparent;
    }
  }
  .menu button:active {
    background: var(--accent);
    color: #fff;
  }
  .ttl {
    display: flex;
    flex-direction: column;
    font-weight: 600;
    min-width: 0;
  }
  .ttl small {
    font-weight: 400;
    font-size: 12px;
    color: var(--secondary);
  }
  .menu hr {
    border: none;
    border-top: 0.5px solid var(--separator);
    margin: 4px 6px;
  }
  /* Widths come from breakpoints.ts through <html data-width>. Under "large",
     tool labels go; on medium windows, labels and buttons that are also in the
     File menu go too. */
  :global(html[data-width="expanded"]) .tl,
  :global(html[data-width="medium"]) .tl,
  :global(html[data-width="compact"]) .tl {
    display: none;
  }
  :global(html[data-width="medium"]) :is(.ml, .learn, .cheat),
  :global(html[data-width="compact"]) :is(.ml, .learn, .cheat) {
    display: none;
  }
  :global(html[data-width="medium"]) .name {
    max-width: 140px;
  }
  :global(html[data-width="compact"]) .sub {
    display: none;
  }
  :global(html[data-width="compact"]) .name {
    max-width: 90px;
  }
  :global(html[data-width="compact"]) .right {
    gap: 4px;
  }
  :global(html[data-width="compact"]) .left {
    min-width: 0;
  }
  /* Side rail: the tools and panel toggles live in the rail. */
  .rail .panelbtn {
    display: none;
  }
  /* Short windows (phones held sideways, docked windows): a slimmer bar so the
     canvas keeps the height. */
  .short .left,
  .short .right {
    min-height: 38px;
  }
  .short .sub {
    display: none;
  }
  .short .btn.icon {
    height: 32px;
  }
  :global(html[data-height="very-short"]) .toolbar .left,
  :global(html[data-height="very-short"]) .toolbar .right {
    min-height: 32px;
  }
  :global(html[data-height="very-short"]) .toolbar .title {
    display: none;
  }
  /* Phone layout: tools live in the bottom bar, panels in bottom sheets, and the
     rest in the File menu, which opens as an action sheet. */
  .compact .desk,
  .compact .diagram,
  .compact .learn,
  .compact .cheat,
  .compact .title {
    display: none;
  }
  /* A backdrop filter would make the fixed action sheet below position inside the bar. */
  .toolbar.compact {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    background: var(--surface-solid);
  }
  .compact .left {
    min-width: 0;
    gap: 2px;
  }
  .compact .right {
    gap: 6px;
  }
  .compact .btn.icon {
    width: 40px;
    height: 40px;
  }
  .fname {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }
  .compact .ut {
    display: none;
  }
  .compact .update {
    width: 34px;
    height: 34px;
    padding: 0;
  }
  .compact .menuwrap {
    order: -1;
  }
  .compact .menuwrap > .btn {
    width: auto;
    max-width: 46vw;
    padding: 0 8px;
    gap: 6px;
  }
  .compact .segmented button {
    height: 34px;
    padding: 0 12px;
  }
  .compact .scrim {
    background: rgba(0, 0, 0, 0.25);
    animation: fade 0.18s;
  }
  .compact .menu {
    position: fixed;
    top: auto;
    left: max(8px, var(--safe-left));
    right: max(8px, var(--safe-right));
    bottom: max(8px, var(--safe-bottom));
    max-height: calc(100% - var(--safe-top) - 60px);
    overflow: auto;
    border-radius: 14px;
    max-width: 560px;
    margin: 0 auto;
    padding: 6px;
    animation: rise 0.22s cubic-bezier(0.2, 0.9, 0.3, 1);
    font-size: 15px;
  }
  .compact .menu button {
    padding: 11px 14px;
    border-radius: 9px;
  }
  .compact .menu kbd {
    display: none;
  }
  @keyframes rise {
    from {
      transform: translateY(40px);
      opacity: 0;
    }
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  .update {
    font-size: 12px;
    padding: 3px 10px;
    border-radius: 999px;
    background: var(--accent, #0a84ff);
    color: #fff;
    gap: 5px;
  }
  .diagram.on {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .update.failing {
    background: var(--red);
  }
</style>
