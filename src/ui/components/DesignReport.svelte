<script lang="ts">
  import { app } from "../state.svelte";
  import { exportText } from "../platform";
  import { buildDesignReport, reportMarkdown, sectionCsv, SECTIONS, type SectionId } from "../../design/report";
  import { closeDesignReport } from "../../design/store.svelte";
  import Icon from "./Icon.svelte";
  import Tile from "./Tile.svelte";

  type Tab = "overview" | SectionId;
  const TABS: { id: Tab; label: string }[] = [
    { id: "overview", label: "Overview" },
    { id: "subnets", label: "IP plan" },
    { id: "addresses", label: "Interfaces" },
    { id: "vlans", label: "VLANs" },
    { id: "inventory", label: "Inventory" },
    { id: "areas", label: "Areas" },
    { id: "cables", label: "Cables" },
  ];

  let tab = $state<Tab>("overview");
  let report = $state(buildDesignReport(app.net, app.notes));
  let copied = $state(false);
  let win = $state<HTMLElement>();
  $effect(() => win?.focus());

  const table = $derived(tab === "overview" ? null : SECTIONS[tab](report));
  const counts = $derived({
    error: report.checks.filter((c) => c.level === "error").length,
    warning: report.checks.filter((c) => c.level === "warning").length,
  });

  function refresh() {
    report = buildDesignReport(app.net, app.notes);
  }

  const slug = () => app.name.replace(/[^\w.-]+/g, "-");

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(reportMarkdown(report, app.name, app.description));
      copied = true;
      setTimeout(() => (copied = false), 1400);
    } catch {
      app.toast("Couldn't copy to the clipboard.", "error");
    }
  }

  function exportMarkdown() {
    exportText(reportMarkdown(report, app.name, app.description), `${slug()}-design.md`, "text/markdown");
  }

  function exportCsv() {
    if (tab === "overview") return;
    exportText(sectionCsv(report, tab), `${slug()}-${tab}.csv`, "text/csv");
  }

  /** Select a device on the canvas from a row in the report. */
  function show(name: string) {
    const d = [...app.net.devices.values()].find((x) => x.hostname === name);
    if (!d) return;
    app.selection = new Set([d.id]);
    app.selectedLink = null;
    closeDesignReport();
  }

  const deviceCols: Partial<Record<SectionId, number[]>> = { inventory: [0], addresses: [0], cables: [1, 3], areas: [] };

  function key(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      closeDesignReport();
    }
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="scrim" onclick={(e) => e.target === e.currentTarget && closeDesignReport()} onkeydown={key}>
  <div class="win" role="dialog" aria-modal="true" aria-label="Design report" tabindex="-1" bind:this={win}>
    <header>
      <div class="ttl">
        <Tile section="design" size={24} />
        <h2>Design Report</h2>
        <span class="muted small sum">{report.summary.devices} devices · {report.summary.links} links · {report.summary.subnets} subnets · {report.summary.vlans} VLANs</span>
      </div>
      <div class="acts">
        <button class="btn plain icon" title="Refresh from the lab" aria-label="Refresh" onclick={refresh}><Icon name="refresh" size={15} /></button>
        <button class="btn" onclick={copyMarkdown}><Icon name={copied ? "check" : "copy"} size={14} /><span class="bl">Copy as Markdown</span></button>
        <button class="btn" onclick={exportMarkdown} aria-label="Export Markdown"><Icon name="download" size={14} /><span class="bl">Export Markdown</span><span class="bs">.md</span></button>
        {#if tab !== "overview"}<button class="btn" onclick={exportCsv} aria-label="Export CSV"><Icon name="download" size={14} /><span class="bl">Export CSV</span><span class="bs">.csv</span></button>{/if}
        <button class="btn plain icon" aria-label="Close" title="Close (Esc)" onclick={closeDesignReport}><Icon name="close" /></button>
      </div>
    </header>
    <div class="bar">
      <div class="segmented" role="tablist" aria-label="Report section">
        {#each TABS as t}
          <button role="tab" aria-selected={tab === t.id} class:on={tab === t.id} onclick={() => (tab = t.id)}>{t.label}</button>
        {/each}
      </div>
    </div>

    <div class="body scroll">
      {#if tab === "overview"}
        <div class="cards">
          <button class="card" onclick={() => (tab = "inventory")}><b>{report.summary.devices}</b><span>Devices</span></button>
          <button class="card" onclick={() => (tab = "subnets")}><b>{report.summary.subnets}</b><span>Subnets</span></button>
          <button class="card" onclick={() => (tab = "vlans")}><b>{report.summary.vlans}</b><span>VLANs</span></button>
          <button class="card" onclick={() => (tab = "cables")}><b>{report.summary.links}</b><span>Cables</span></button>
          <button class="card" onclick={() => (tab = "areas")}><b>{report.summary.areas}</b><span>Areas</span></button>
        </div>

        <h3>Design checks</h3>
        {#if !report.checks.length}
          <p class="ok"><Icon name="check" size={14} />No problems found in addressing, VLANs or cabling.</p>
        {:else}
          <p class="muted small">{counts.error} problems, {counts.warning} warnings, {report.checks.length - counts.error - counts.warning} notes.</p>
          <ul class="checks">
            {#each report.checks as c}
              <li class={c.level}><span class="lvl">{c.level === "error" ? "Problem" : c.level === "warning" ? "Warning" : "Note"}</span>{c.text}</li>
            {/each}
          </ul>
        {/if}

        <h3>Sites and zones</h3>
        <p class="muted small">
          Group devices with the Area tool (A) in the toolbar: draw a site, building, room, rack, security zone, VLAN or cloud around them and name it, such as “HQ”, “DMZ” or “Rack A”. Devices inside an area are listed under it in the inventory and cable schedule, and moving an area moves everything in it.
        </p>
      {:else if table}
        {#if table.rows.length}
          <table>
            <thead><tr>{#each table.head as h}<th>{h}</th>{/each}</tr></thead>
            <tbody>
              {#each table.rows as row}
                <tr>
                  {#each row as cell, i}
                    <td class:mono={typeof cell === "number" || /^\d+\.\d+\.\d+\.\d+/.test(String(cell))}>
                      {#if deviceCols[tab]?.includes(i) && cell}<button class="link" onclick={() => show(String(cell))}>{cell}</button>{:else}{cell}{/if}
                    </td>
                  {/each}
                </tr>
              {/each}
            </tbody>
          </table>
        {:else}
          <p class="muted none">Nothing here yet. Add devices, addresses or VLANs to the lab and press Refresh.</p>
        {/if}
      {/if}
    </div>
  </div>
</div>

<style>
  .bs {
    display: none;
  }
  .bar :global(.segmented button) {
    white-space: nowrap;
  }
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 1050;
    background: rgba(0, 0, 0, 0.25);
    display: grid;
    place-items: center;
  }
  .win:focus {
    outline: none;
  }
  .win {
    width: min(1180px, 96vw);
    height: min(820px, 92vh);
    background: var(--window);
    border-radius: 14px;
    box-shadow: var(--shadow), 0 30px 80px rgba(0, 0, 0, 0.3);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 12px 14px 4px 18px;
  }
  .ttl,
  .acts {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .acts .btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  h2 {
    font: 600 17px var(--font-display);
    margin: 0;
  }
  h3 {
    font: 600 14px var(--font-display);
    margin: 22px 0 8px;
  }
  .small {
    font-size: 12px;
  }
  .bar {
    padding: 8px 18px 10px;
    border-bottom: 0.5px solid var(--separator);
    overflow-x: auto;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 14px 18px 24px;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 10px;
  }
  .card {
    all: unset;
    background: var(--elevated);
    box-shadow: var(--shadow-sm);
    border-radius: var(--r-lg);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  button.card {
    cursor: pointer;
  }
  button.card:hover {
    background: var(--accent-soft);
  }
  .card b {
    font: 600 24px var(--font-display);
  }
  .card span {
    color: var(--secondary);
    font-size: 12px;
  }
  .checks {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .checks li {
    background: var(--elevated);
    border-radius: var(--r-md);
    padding: 8px 10px;
    font-size: 13px;
    border-left: 3px solid var(--gray);
  }
  .checks li.error {
    border-left-color: var(--red);
  }
  .checks li.warning {
    border-left-color: var(--orange);
  }
  .lvl {
    font-weight: 600;
    margin-right: 8px;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--secondary);
  }
  .error .lvl {
    color: var(--red);
  }
  .warning .lvl {
    color: var(--orange);
  }
  .ok {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--green);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
    background: var(--elevated);
    border-radius: var(--r-md);
    overflow: hidden;
    box-shadow: var(--shadow-sm);
  }
  th {
    text-align: left;
    font-weight: 600;
    color: var(--secondary);
    background: var(--fill);
    position: sticky;
    top: 0;
  }
  th,
  td {
    padding: 6px 10px;
    border-bottom: 0.5px solid var(--separator);
    vertical-align: top;
  }
  tbody tr:last-child td {
    border-bottom: none;
  }
  td.mono {
    font-family: var(--mono);
    font-size: 12px;
  }
  .link {
    all: unset;
    color: var(--accent);
    cursor: pointer;
  }
  .link:hover {
    text-decoration: underline;
  }
  .none {
    text-align: center;
    margin-top: 40px;
  }
  /* Phones: full screen, clear of the notch, with short button labels. */
  :global(html[data-nav="bottom"]) .win,
  :global(html[data-height="short"]) .win,
  :global(html[data-height="very-short"]) .win {
    width: 100%;
    height: 100%;
    border-radius: 0;
    padding: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left);
  }
  :global(html[data-nav="bottom"]) header,
  :global(html[data-height="short"]) header,
  :global(html[data-height="very-short"]) header {
    flex-wrap: nowrap;
    padding: 8px 8px 4px 16px;
  }
  :global(html[data-nav="bottom"]) .ttl,
  :global(html[data-height="short"]) .ttl,
  :global(html[data-height="very-short"]) .ttl {
    min-width: 0;
  }
  :global(html[data-nav="bottom"]) .ttl h2,
  :global(html[data-height="short"]) .ttl h2,
  :global(html[data-height="very-short"]) .ttl h2 {
    white-space: nowrap;
  }
  :global(html[data-nav="bottom"]) .sum,
  :global(html[data-nav="bottom"]) .bl,
  :global(html[data-height="short"]) .sum,
  :global(html[data-height="short"]) .bl,
  :global(html[data-height="very-short"]) .sum,
  :global(html[data-height="very-short"]) .bl {
    display: none;
  }
  :global(html[data-nav="bottom"]) .bs,
  :global(html[data-height="short"]) .bs,
  :global(html[data-height="very-short"]) .bs {
    display: inline;
  }
  :global(html[data-nav="bottom"]) .acts,
  :global(html[data-height="short"]) .acts,
  :global(html[data-height="very-short"]) .acts {
    gap: 4px;
  }
  :global(html[data-nav="bottom"]) .bar,
  :global(html[data-nav="bottom"]) .body,
  :global(html[data-height="short"]) .bar,
  :global(html[data-height="short"]) .body,
  :global(html[data-height="very-short"]) .bar,
  :global(html[data-height="very-short"]) .body {
    padding-left: 12px;
    padding-right: 12px;
  }
</style>
