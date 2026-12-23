<script lang="ts">
  import Tile from "./Tile.svelte";
  import { app } from "../state.svelte";
  import { prefs, savePrefs } from "../prefs.svelte";
  import { renderSvg, svgDataUrl, exportImage } from "../imageExport";
  import { fitScale } from "../png";

  const s = prefs.imageExport;
  let selectionOnly = $state(false);
  let busy = $state(false);
  let error = $state("");

  const hasSelection = app.selection.size > 0;
  const rendered = $derived(renderSvg(s, selectionOnly));
  const preview = $derived(svgDataUrl(rendered.svg));
  const scale = $derived(fitScale(rendered.width, rendered.height, s.scale));
  const fmt = (v: number) => Math.round(v).toLocaleString();

  function set<K extends keyof typeof s>(k: K, v: (typeof s)[K]) {
    s[k] = v;
    savePrefs();
  }

  async function run() {
    busy = true;
    error = "";
    try {
      if (await exportImage(s, selectionOnly)) app.sheet = null;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }
</script>

<h2 class="tiled"><Tile section="image" size={26} />Export Image</h2>
<div class="preview" class:checker={s.transparent} class:dark={s.style === "canvas" && !s.transparent}>
  <img src={preview} alt="Export preview" />
</div>

<div class="group">
  <div class="row">
    <span class="label">Format</span>
    <div class="segmented">
      <button class:on={s.format === "png"} onclick={() => set("format", "png")}>PNG</button>
      <button class:on={s.format === "svg"} onclick={() => set("format", "svg")}>SVG</button>
    </div>
  </div>
  {#if s.format === "png"}
    <div class="row">
      <span class="label">Resolution<br /><span class="muted small">{fmt(rendered.width * scale)} × {fmt(rendered.height * scale)} px{scale < s.scale ? `, reduced to ${scale}x: larger is too big for this device` : ""}</span></span>
      <div class="segmented">
        {#each [1, 2, 3, 4] as const as k}
          <button class:on={s.scale === k} onclick={() => set("scale", k)}>{k}x</button>
        {/each}
      </div>
    </div>
  {:else}
    <div class="row"><span class="label muted small">SVG stays sharp at any zoom and opens in draw.io, Visio, Figma, Inkscape and browsers.</span></div>
  {/if}
  <div class="row">
    <span class="label">Style</span>
    <div class="segmented">
      <button class:on={s.style === "diagram"} onclick={() => set("style", "diagram")}>Diagram</button>
      <button class:on={s.style === "canvas"} onclick={() => set("style", "canvas")}>As on screen</button>
    </div>
  </div>
</div>

<div class="section-title">Include</div>
<div class="group">
  <div class="row"><span class="label">Interface labels</span><input type="checkbox" class="switch" checked={s.portLabels} onchange={(e) => set("portLabels", e.currentTarget.checked)} /></div>
  <div class="row"><span class="label">IP addresses and subnets</span><input type="checkbox" class="switch" checked={s.addresses} onchange={(e) => set("addresses", e.currentTarget.checked)} /></div>
  <div class="row"><span class="label">Notes</span><input type="checkbox" class="switch" checked={s.notes} disabled={selectionOnly} onchange={(e) => set("notes", e.currentTarget.checked)} /></div>
  <div class="row"><span class="label">Title and cable legend</span><input type="checkbox" class="switch" checked={s.legend} onchange={(e) => set("legend", e.currentTarget.checked)} /></div>
  <div class="row"><span class="label">Transparent background</span><input type="checkbox" class="switch" checked={s.transparent} onchange={(e) => set("transparent", e.currentTarget.checked)} /></div>
  {#if hasSelection}
    <div class="row"><span class="label">Only the {app.selection.size} selected device{app.selection.size === 1 ? "" : "s"}</span><input type="checkbox" class="switch" bind:checked={selectionOnly} /></div>
  {/if}
</div>

{#if error}<p class="small" style="color:var(--red)">{error}</p>{/if}
<div class="foot">
  <span style="flex:1"></span>
  <button class="btn" onclick={() => (app.sheet = null)}>Cancel</button>
  <button class="btn primary" disabled={busy} onclick={run}>{busy ? "Exporting…" : `Export ${s.format.toUpperCase()}…`}</button>
</div>

<style>
  h2 {
    font: 600 18px var(--font-display);
    margin: 0 0 10px;
  }
  .preview {
    display: grid;
    place-items: center;
    height: 240px;
    border-radius: 10px;
    background: #fff;
    border: 0.5px solid var(--separator);
    margin-bottom: 14px;
    padding: 8px;
    overflow: hidden;
  }
  .preview.dark {
    background: var(--canvas);
  }
  .preview.checker {
    background: repeating-conic-gradient(#e6e6ea 0% 25%, #fff 0% 50%) 50% / 16px 16px;
  }
  .preview img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.12));
  }
  .small {
    font-size: 11px;
  }
  .foot {
    display: flex;
    gap: 8px;
    margin-top: 18px;
    align-items: center;
  }
</style>
