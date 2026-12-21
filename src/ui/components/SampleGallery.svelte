<script lang="ts">
  import { SAMPLES, CATEGORIES, type LabCategory } from "../samples";
  import { loadSample } from "../actions";
  import Icon from "./Icon.svelte";

  let cat = $state<LabCategory | "All">("All");
  let query = $state("");

  const list = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return SAMPLES.filter((s) => {
      if (cat !== "All" && s.category !== cat) return false;
      if (!q) return true;
      const hay = [s.title, s.summary, s.category, s.level, ...s.objectives.map((o) => `${o} network+ ${o}`), s.guide?.goal ?? "", s.fault ? "troubleshooting fault broken" : ""].join(" ").toLowerCase();
      return q.split(/\s+/).every((w) => hay.includes(w));
    });
  });
  const counts = $derived(Object.fromEntries(CATEGORIES.map((c) => [c.id, SAMPLES.filter((s) => s.category === c.id).length])));
</script>

<div class="gallery">
  <div class="ghead">
    <div class="section-title">Sample labs <span class="muted">{SAMPLES.length}</span></div>
    <label class="search">
      <Icon name="search" size={13} />
      <input placeholder="Search labs, e.g. duplex, VLAN, 5.2" bind:value={query} />
    </label>
  </div>
  <div class="cats" role="tablist">
    <button role="tab" aria-selected={cat === "All"} class:on={cat === "All"} onclick={() => (cat = "All")}>All</button>
    {#each CATEGORIES as c}
      <button role="tab" aria-selected={cat === c.id} class:on={cat === c.id} title={c.blurb} onclick={() => (cat = c.id)}>{c.id} <span class="n">{counts[c.id]}</span></button>
    {/each}
  </div>
  {#if cat !== "All"}<p class="muted blurb">{CATEGORIES.find((c) => c.id === cat)?.blurb}</p>{/if}
  <div class="sgrid">
    {#each list as s (s.id)}
      <button class="card" onclick={() => loadSample(s.id)}>
        <span class="top">
          <span class="lvl lvl-{s.level.toLowerCase()}">{s.level}</span>
          {#if s.fault}<span class="lvl fault">Fix it</span>{/if}
          <span class="obj">{s.objectives.map((o) => (o === "CCNA" ? "CCNA" : `N+ ${o}`)).join(" · ")}</span>
        </span>
        <b>{s.title}</b>
        <span class="muted">{s.summary}</span>
      </button>
    {:else}
      <p class="muted">No labs match “{query}”.</p>
    {/each}
  </div>
</div>

<style>
  .ghead {
    display: flex;
    align-items: center;
    gap: 10px;
    justify-content: space-between;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    border-radius: 8px;
    background: var(--fill);
    color: var(--secondary, inherit);
    flex: 0 1 260px;
  }
  .search input {
    all: unset;
    flex: 1;
    font-size: 12px;
    color: var(--label);
  }
  .cats {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 10px 0 8px;
  }
  .cats button {
    all: unset;
    cursor: pointer;
    font-size: 12px;
    padding: 3px 10px;
    border-radius: 99px;
    background: var(--fill);
  }
  .cats button.on {
    background: var(--accent);
    color: #fff;
  }
  .cats .n {
    opacity: 0.65;
    font-size: 11px;
  }
  .blurb {
    margin: 0 0 8px;
    font-size: 12px;
  }
  .sgrid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .card {
    all: unset;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 12px 14px;
    border-radius: 10px;
    background: var(--elevated);
    box-shadow: var(--shadow-sm);
    font-size: 12px;
  }
  .card b {
    font-size: 13px;
  }
  .card:hover,
  .card:focus-visible {
    box-shadow: 0 0 0 2px var(--accent);
  }
  .top {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .obj {
    margin-left: auto;
    font-size: 10px;
    opacity: 0.6;
  }
  .lvl {
    font-size: 10px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 4px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .lvl-beginner {
    background: color-mix(in srgb, var(--green) 20%, transparent);
    color: var(--green);
  }
  .lvl-intermediate {
    background: color-mix(in srgb, var(--orange) 20%, transparent);
    color: var(--orange);
  }
  .lvl-advanced {
    background: color-mix(in srgb, var(--purple) 20%, transparent);
    color: var(--purple);
  }
  .fault {
    background: color-mix(in srgb, var(--red, #ff3b30) 18%, transparent);
    color: var(--red, #ff3b30);
  }
  :global(html[data-width="compact"]) .sgrid,
  :global(html[data-width="medium"]) .sgrid {
    grid-template-columns: 1fr;
  }
</style>
