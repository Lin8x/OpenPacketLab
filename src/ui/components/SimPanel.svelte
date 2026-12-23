<script lang="ts">
  import { app, ALL_PROTOCOLS } from "../state.svelte";
  import { describeLayers } from "../../engine/packets";
  import Icon from "./Icon.svelte";
  import { layout } from "../layout.svelte";

  let showFilters = $state(false);
  let height = $state(260);
  // Never more than about half the window, so short windows keep some canvas;
  // the list inside scrolls.
  const shown = $derived(Math.round(Math.min(height, Math.max(110, layout.vh * (layout.short ? 0.42 : 0.5)))));
  let listEl: HTMLDivElement | undefined = $state();

  const events = $derived(app.events);
  const future = $derived(app.futureEvents);
  const selected = $derived(events.find((e) => e.id === app.selectedEvent) ?? future.find((e) => e.id === app.selectedEvent));
  const selectedIsFuture = $derived(!!selected && !events.includes(selected));
  const layers = $derived(selected?.tx ? describeLayers(selected.tx.frame) : selected?.drop ? describeLayers(selected.drop.frame) : []);

  $effect(() => {
    void events.length;
    if (listEl && listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 80) listEl.scrollTop = listEl.scrollHeight;
  });

  function name(id: string) {
    return app.device(id)?.hostname ?? "—";
  }

  function toggle(p: string) {
    const s = new Set(app.filters);
    if (s.has(p)) s.delete(p);
    else s.add(p);
    app.filters = s;
  }

  function resize(e: PointerEvent) {
    const y0 = e.clientY;
    const h0 = shown;
    const move = (ev: PointerEvent) => (height = Math.max(110, Math.min(window.innerHeight - 160, h0 - (ev.clientY - y0))));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
</script>

<section class="sim" style:height="{shown}px" aria-label="Simulation">
  <div class="grip" onpointerdown={resize} role="separator" aria-orientation="horizontal"></div>
  <div class="bar">
    <div class="ctl">
      <button class="btn plain icon" title={app.simStale ? "Restart: begin a new run from the current setup" : "Restart from the beginning (pings and commands play again)"} aria-label="Restart from the beginning" disabled={!app.simStale && app.simStep === 0} onclick={() => app.restartSimulation()}><Icon name="start" /></button>
      <button class="btn plain icon" title="Step back (Shift+Space)" aria-label="Step back" disabled={!app.canRewind || app.simStep === 0} onclick={() => app.stepBack()}><Icon name="back" /></button>
      <button class="btn primary icon play" title={app.playing ? "Pause" : "Play"} aria-label={app.playing ? "Pause" : "Play"} onclick={() => (app.playing = !app.playing)}><Icon name={app.playing ? "pause" : "play"} fill={!app.playing} /></button>
      <button class="btn plain icon" title="Step forward (Space)" aria-label="Step forward" onclick={() => app.step()}><Icon name="step" /></button>
      <label class="speed" title="Playback speed">
        <Icon name="forward" size={14} />
        <input type="range" min="0.25" max="4" step="0.25" bind:value={app.speed} aria-label="Playback speed" />
        <span class="mono">{app.speed}×</span>
      </label>
    </div>
    <div class="mid">
      <div class="time mono">{(app.tick, (app.net.time / 1000).toFixed(3))} s</div>
      {#if app.simStale}
        <span class="muted small" title="A change to the network can't be replayed. Restart begins a new run from the current setup.">Rewind off: network changed</span>
      {:else if app.simSteps > 0}
        <label class="scrub" title="Drag to jump to any step of this run">
          <input type="range" min="0" max={app.simSteps} step="1" value={app.simStep} onchange={(e) => app.goToStep(Number(e.currentTarget.value))} aria-label="Timeline position" />
          <span class="mono small">Step {app.simStep}/{app.simSteps}</span>
        </label>
      {/if}
    </div>
    <div class="ctl">
      <span class="muted count">{events.length} events</span>
      <button class="btn" title="Clear the event list and start a new run from the current setup, forgetting recorded pings and commands" aria-label="Clear" onclick={() => app.resetSimulation()}><Icon name="reset" size={15} /><span class="bl">Clear</span></button>
      <div class="fwrap">
        <button class="btn" title="Choose which protocols to show" aria-label="Protocols ({app.filters.size})" onclick={() => (showFilters = !showFilters)}><Icon name="filter" size={15} /><span class="bl">Protocols </span>({app.filters.size})</button>
        {#if showFilters}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="scrim" onclick={() => (showFilters = false)}></div>
          <div class="filters">
            <div class="fh">
              <button class="linkbtn" onclick={() => (app.filters = new Set(ALL_PROTOCOLS))}>All</button>
              <button class="linkbtn" onclick={() => (app.filters = new Set())}>None</button>
            </div>
            <div class="fgrid">
              {#each ALL_PROTOCOLS as p}
                <label><input type="checkbox" checked={app.filters.has(p)} onchange={() => toggle(p)} />{p}</label>
              {/each}
            </div>
            <p class="muted small">Hidden protocols still run; they are just skipped when stepping.</p>
          </div>
        {/if}
      </div>
    </div>
  </div>
  <div class="body">
    <div class="list scroll" bind:this={listEl}>
      {#if events.length}
        <table class="list">
          <thead><tr><th>Time (s)</th><th>From</th><th>To</th><th>Type</th><th>Info</th></tr></thead>
          <tbody>
            {#each events as e (e.id)}
              <tr class:sel={app.selectedEvent === e.id} onclick={() => (app.selectedEvent = e.id)} ondblclick={() => app.canRewind && app.rewindTo(e.id)}>
                <td class="mono">{(e.time / 1000).toFixed(3)}</td>
                <td>{name(e.from)}</td>
                <td>{e.status === "dropped" ? "✕ dropped" : name(e.to)}</td>
                <td><span class="proto">{e.proto}</span></td>
                <td class="info" title={e.info}>{e.info}{e.status === "lost" ? " (lost: link down)" : ""}</td>
              </tr>
            {/each}
            {#each future as e (e.id)}
              <tr class="ahead" class:sel={app.selectedEvent === e.id} title="Ahead of the current point. Step forward to replay it, or double-click to jump here." onclick={() => (app.selectedEvent = e.id)} ondblclick={() => app.rewindTo(e.id)}>
                <td class="mono">{(e.time / 1000).toFixed(3)}</td>
                <td>{name(e.from)}</td>
                <td>{e.status === "dropped" ? "✕ dropped" : name(e.to)}</td>
                <td><span class="proto">{e.proto}</span></td>
                <td class="info" title={e.info}>{e.info}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {:else}
        <div class="emptyl muted">
          <img src="./illustrations/belljar.png" alt="" width="72" height="72" />
          <p><b>Simulation mode</b> pauses time so you can follow every frame.</p>
          <p>Send a ping with the Ping tool, or run a command on a device, then press <kbd>Space</kbd> or ▶ to step through the events.</p>
          <p>Go back with ◀| (<kbd>Shift</kbd>+<kbd>Space</kbd>), restart with ⏮, or double-click an event to rewind to it.</p>
        </div>
      {/if}
    </div>
    <div class="pdu scroll" class:none={!selected}>
      {#if selected}
        <div class="pduhead">
          <span class="proto">{selected.proto}</span>
          <span class="muted">{name(selected.from)}{selected.status === "dropped" ? "" : ` → ${name(selected.to)}`}</span>
          {#if app.canRewind && selected.step !== app.simStep}
            <button class="btn jump" title="Rebuild the run up to the moment this frame was sent" onclick={() => app.rewindTo(selected.id)}><Icon name={selectedIsFuture ? "step" : "back"} size={14} />{selectedIsFuture ? "Jump here" : "Rewind here"}</button>
          {/if}
        </div>
        {#if selected.status === "dropped"}<div class="drop"><Icon name="warning" size={15} />{selected.info}</div>{/if}
        {#each layers as l}
          <div class="layer">
            <div class="lt"><span>{l.title}</span><span class="muted small">{l.layer}</span></div>
            {#each l.fields as [k, v]}
              <div class="kv"><span class="muted">{k}</span><span class="mono v">{v}</span></div>
            {/each}
          </div>
        {/each}
      {:else}
        <div class="emptyl muted">Select an event to inspect the packet layer by layer.</div>
      {/if}
    </div>
  </div>
</section>

<style>
  .sim {
    flex: none;
    display: flex;
    flex-direction: column;
    background: var(--surface-solid);
    border-top: 0.5px solid var(--separator);
    position: relative;
    container: sim / inline-size;
  }
  .grip {
    position: absolute;
    top: -3px;
    left: 0;
    right: 0;
    height: 6px;
    cursor: ns-resize;
    z-index: 2;
  }
  @media (pointer: coarse) {
    .grip {
      top: -10px;
      height: 20px;
      touch-action: none;
    }
  }
  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    padding: 6px 10px;
    border-bottom: 0.5px solid var(--separator);
    gap: 6px 16px;
  }
  .ctl {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    min-width: 0;
  }
  .ctl:last-child {
    margin-left: auto;
  }
  /* The panel sits between the library and the inspector, so it can be much
     narrower than the window. Drop the button labels before wrapping further. */
  @container sim (max-width: 720px) {
    .bl,
    .count {
      display: none;
    }
    .bar {
      gap: 6px 10px;
    }
    .speed input {
      width: 50px;
    }
  }
  .play {
    border-radius: 50%;
    width: 30px;
    height: 30px;
  }
  .speed {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-left: 8px;
    color: var(--secondary);
  }
  .speed input {
    width: 70px;
    accent-color: var(--accent);
  }
  .time {
    font-size: 15px;
    font-weight: 500;
    white-space: nowrap;
  }
  .mid {
    display: flex;
    align-items: center;
    gap: 12px;
    flex: none;
  }
  .scrub {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--secondary);
  }
  .scrub span,
  .ctl > .muted {
    white-space: nowrap;
  }
  .scrub input {
    width: 90px;
    accent-color: var(--accent);
  }
  tr.ahead td {
    opacity: 0.45;
  }
  tr.ahead.sel td {
    opacity: 1;
  }
  .jump {
    margin-left: auto;
  }
  .body {
    flex: 1;
    display: flex;
    min-height: 0;
  }
  /* Phones: the event list and the packet details stack instead of sharing the width. */
  @container sim (max-width: 560px) {
    .body {
      flex-direction: column;
    }
    .pdu {
      min-width: 0;
      flex: 1.2;
      border-left: none;
      border-top: 0.5px solid var(--separator);
    }
    .pdu.none {
      display: none;
    }
    .ctl:last-child {
      margin-left: 0;
    }
  }
  .list {
    flex: 1.6;
    min-width: 0;
  }
  .list tr {
    cursor: default;
  }
  .info {
    max-width: 480px;
  }
  .proto {
    display: inline-block;
    font-size: 11px;
    font-weight: 600;
    padding: 0 6px;
    border-radius: 4px;
    background: var(--fill);
  }
  tr.sel .proto {
    background: rgba(255, 255, 255, 0.25);
  }
  .pdu {
    flex: 1;
    min-width: 260px;
    border-left: 0.5px solid var(--separator);
    padding: 10px 12px;
  }
  .pduhead {
    display: flex;
    gap: 8px;
    align-items: center;
    margin-bottom: 8px;
  }
  .layer {
    background: var(--elevated);
    border-radius: 8px;
    box-shadow: var(--shadow-sm);
    padding: 8px 10px;
    margin-bottom: 8px;
  }
  .lt {
    display: flex;
    justify-content: space-between;
    font-weight: 600;
    margin-bottom: 4px;
  }
  .kv {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 12px;
    padding: 1px 0;
  }
  .v {
    text-align: right;
    word-break: break-all;
    user-select: text;
    white-space: pre-wrap;
  }
  .drop {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--red);
    margin-bottom: 8px;
    font-weight: 500;
  }
  .emptyl {
    padding: 16px;
    max-width: 520px;
  }
  .fwrap {
    position: relative;
  }
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 30;
  }
  .filters {
    position: absolute;
    right: 0;
    bottom: 36px;
    z-index: 31;
    width: 280px;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--elevated);
    box-shadow: var(--shadow);
  }
  .fh {
    display: flex;
    gap: 12px;
    margin-bottom: 8px;
  }
  .fgrid {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 4px 8px;
  }
  .fgrid label {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
  }
  .linkbtn {
    all: unset;
    color: var(--accent);
    font-weight: 500;
  }
  .small {
    font-size: 11px;
  }
</style>
