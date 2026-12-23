<script lang="ts">
  import { ENTRIES, categories, entry, search, PLATFORM_LABEL, MODE_LABEL, type Platform } from "../../cheatsheet";
  import { cheatsheet, closeCheatsheet, lessonLinks } from "../../cheatsheet/store.svelte";
  import Icon from "./Icon.svelte";
  import Tile from "./Tile.svelte";
  import { layout } from "../layout.svelte";
  import CheatDiagram from "./CheatDiagram.svelte";

  let q = $state("");
  let platform = $state<Platform | "all">(cheatsheet.preset?.platform ?? "all");
  let device = $state<"all" | "router" | "switch">(cheatsheet.preset?.device ?? "all");
  let exam = $state<"all" | "Net+" | "CCNA">("all");
  let simOnly = $state(false);
  let category = $state<string | null>(null);
  let copied = $state<string | null>(null);
  let detailEl = $state<HTMLElement>();
  // One column at a time on the same shapes as the full-screen CSS below.
  const narrow = $derived(layout.compact || layout.short || layout.width === "compact" || layout.width === "medium");

  const results = $derived(search({ q, platform, device, exam, simOnly, category }));
  const cats = $derived(categories(platform));
  const current = $derived((cheatsheet.id && entry(cheatsheet.id)) || results[0] || null);
  const simCount = ENTRIES.filter((e) => e.sim).length;

  $effect(() => {
    // Keep the open entry visible after filtering.
    if (cheatsheet.id && !results.some((r) => r.id === cheatsheet.id) && results.length && (q || category)) cheatsheet.id = results[0].id;
  });

  // When opened at an entry (e.g. from a lesson), show it in the list too.
  $effect(() => {
    if (cheatsheet.id) queueMicrotask(() => document.getElementById(`cs-${cheatsheet.id}`)?.scrollIntoView({ block: "nearest" }));
  });

  function pick(id: string) {
    cheatsheet.id = id;
    detailEl?.scrollTo({ top: 0 });
  }

  function setPlatform(p: Platform | "all") {
    platform = p;
    category = null;
    if (p !== "ios") device = "all";
  }

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      copied = key;
      setTimeout(() => copied === key && (copied = null), 1400);
    } catch {
      /* clipboard unavailable */
    }
  }

  /** Command lines typed in the example (prompt stripped). */
  function typed(example: string) {
    return example
      .split("\n")
      .map((l) => l.match(/^(?:[A-Za-z0-9_-]+(?:\([a-z0-9-]+\))?[>#]|C:\\>|PS C:\\>|\$|%)\s?(.+)$/)?.[1])
      .filter((x): x is string => !!x)
      .join("\n");
  }

  function key(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      closeCheatsheet();
      return;
    }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && (e.target as HTMLElement).closest(".list, .search")) {
      e.preventDefault();
      const i = results.findIndex((r) => r.id === current?.id);
      const n = results[Math.max(0, Math.min(results.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
      if (n) {
        pick(n.id);
        document.getElementById(`cs-${n.id}`)?.scrollIntoView({ block: "nearest" });
      }
    }
  }

  let showDetail = $state(false);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="scrim" onclick={(e) => e.target === e.currentTarget && closeCheatsheet()} onkeydown={key}>
  <div class="win" role="dialog" aria-modal="true" aria-label="Command cheatsheet">
    <header>
      <div class="ttl">
        <Tile section="cheatsheet" size={24} />
        <h2>Command Cheatsheet</h2>
        <span class="muted small">{ENTRIES.length} commands · {simCount} work in OpenPacketLab</span>
      </div>
      <button class="btn plain icon" aria-label="Close" title="Close (Esc)" onclick={closeCheatsheet}><Icon name="close" /></button>
    </header>
    <div class="bar">
      <label class="search">
        <Icon name="search" size={15} />
        <!-- svelte-ignore a11y_autofocus -->
        <input autofocus placeholder="Search commands, errors, protocols… e.g. vlan, giants, dns" bind:value={q} />
        {#if q}<button class="clear" aria-label="Clear search" onclick={() => (q = "")}><Icon name="close" size={12} /></button>{/if}
      </label>
      <div class="segmented" role="tablist" aria-label="Platform">
        <button class:on={platform === "all"} onclick={() => setPlatform("all")}>All</button>
        {#each Object.entries(PLATFORM_LABEL) as [p, l]}
          <button class:on={platform === p} onclick={() => setPlatform(p as Platform)}>{l}</button>
        {/each}
      </div>
    </div>
    <div class="bar sub">
      {#if platform === "ios" || platform === "all"}
        <div class="segmented small-seg" aria-label="Device">
          <button class:on={device === "all"} onclick={() => (device = "all")}>Any device</button>
          <button class:on={device === "router"} onclick={() => (device = "router")}>Router</button>
          <button class:on={device === "switch"} onclick={() => (device = "switch")}>Switch</button>
        </div>
      {/if}
      <div class="segmented small-seg" aria-label="Exam">
        <button class:on={exam === "all"} onclick={() => (exam = "all")}>Any exam</button>
        <button class:on={exam === "Net+"} onclick={() => (exam = "Net+")}>Network+</button>
        <button class:on={exam === "CCNA"} onclick={() => (exam = "CCNA")}>CCNA</button>
      </div>
      <label class="chk"><input type="checkbox" class="switch" bind:checked={simOnly} />Works in OpenPacketLab</label>
    </div>

    <div class="body" class:detail-open={narrow && showDetail}>
      <nav class="cats scroll" aria-label="Categories">
        <button class:on={category === null} onclick={() => (category = null)}>All topics</button>
        {#each cats as c}
          <button class:on={category === c} onclick={() => (category = category === c ? null : c)}>{c}</button>
        {/each}
      </nav>

      <div class="list scroll" role="listbox" aria-label="Commands" tabindex="-1">
        {#each results as r (r.id)}
          <button id="cs-{r.id}" role="option" aria-selected={current?.id === r.id} class:on={current?.id === r.id} onclick={() => { pick(r.id); showDetail = true; }}>
            <code>{r.syntax}</code>
            <span class="lt">{r.title}</span>
            <span class="meta">
              <span class="pf pf-{r.platform}">{PLATFORM_LABEL[r.platform]}{r.device && r.device !== "both" ? ` · ${r.device}` : ""}</span>
              {#if r.sim}<span class="simdot" title="Works in OpenPacketLab"><Icon name="check" size={11} /></span>{/if}
            </span>
          </button>
        {:else}
          <p class="muted none">No commands match. Try fewer words or clear the filters.</p>
        {/each}
      </div>

      <article class="detail scroll" bind:this={detailEl}>
        {#if current}
          {#if narrow}<button class="btn plain back" onclick={() => (showDetail = false)}><Icon name="chevronRight" size={14} />All commands</button>{/if}
          <div class="badges">
            <span class="pf pf-{current.platform}">{PLATFORM_LABEL[current.platform]}</span>
            {#if current.device}<span class="tag">{current.device === "both" ? "Router & switch" : current.device === "router" ? "Router" : "Switch"}</span>{/if}
            {#if current.mode}<span class="tag mono">{MODE_LABEL[current.mode]}</span>{/if}
            {#each current.exam ?? [] as x}<span class="tag exam">{x === "Net+" ? "Network+" : x}</span>{/each}
            {#if current.sim}<span class="tag ok"><Icon name="check" size={11} />Works in OpenPacketLab</span>{:else if current.platform === "ios"}<span class="tag dim">Reference only, not simulated yet</span>{/if}
          </div>
          <h3>{current.title}</h3>
          <div class="syntax">
            <code>{current.syntax}</code>
            <button class="btn plain icon" title="Copy" aria-label="Copy syntax" onclick={() => copy(current.syntax, "syn")}><Icon name={copied === "syn" ? "check" : "copy"} size={14} /></button>
          </div>
          {#if current.aliases?.length}<p class="muted small">Also written: {current.aliases.join(", ")}</p>{/if}
          <p class="lead">{current.summary}</p>
          <p>{current.explain}</p>

          <CheatDiagram d={current.diagram} />

          <div class="section-title">Example</div>
          <div class="term">
            <button class="btn plain icon cp" title="Copy commands" aria-label="Copy example commands" onclick={() => copy(typed(current.example) || current.example, "ex")}><Icon name={copied === "ex" ? "check" : "copy"} size={14} /></button>
            <pre>{current.example}</pre>
          </div>
          {#if current.output}
            <div class="section-title">Output</div>
            <div class="term out"><pre>{current.output}</pre></div>
          {/if}
          {#if current.fields?.length}
            <div class="section-title">Reading the output</div>
            <table class="fields">
              <tbody>
                {#each current.fields as [f, m]}<tr><th>{f}</th><td>{m}</td></tr>{/each}
              </tbody>
            </table>
          {/if}
          {#if current.tips?.length}
            <div class="section-title">Tips</div>
            <ul class="tips">{#each current.tips as t}<li>{t}</li>{/each}</ul>
          {/if}
          {#if current.related?.length}
            <div class="section-title">Related</div>
            <div class="chips">
              {#each current.related as id}
                {@const r = entry(id)}
                {#if r}<button class="chip" onclick={() => pick(id)}><code>{r.syntax.split("  ")[0]}</code><span class="muted">{PLATFORM_LABEL[r.platform]}</span></button>{/if}
              {/each}
            </div>
          {/if}
          {#if lessonLinks.open && current.lessons?.length}
            <div class="section-title">Learn more</div>
            <div class="chips">
              {#each current.lessons as id}
                {@const t = lessonLinks.title?.(id)}
                {#if t}<button class="chip lesson" onclick={() => { closeCheatsheet(); lessonLinks.open?.(id); }}><Icon name="book" size={13} />{t}</button>{/if}
              {/each}
            </div>
          {/if}
        {/if}
      </article>
    </div>
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 1050;
    background: rgba(0, 0, 0, 0.25);
    display: grid;
    place-items: center;
    animation: fade 0.15s;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  .win {
    width: min(1240px, 96vw);
    height: min(860px, 92vh);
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
    padding: 12px 14px 4px 18px;
  }
  .ttl {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  h2 {
    font: 600 17px var(--font-display);
    margin: 0;
  }
  .small {
    font-size: 11px;
  }
  .bar {
    display: flex;
    gap: 10px;
    align-items: center;
    padding: 6px 18px;
    flex-wrap: wrap;
  }
  .bar.sub {
    padding-top: 0;
    padding-bottom: 10px;
    border-bottom: 0.5px solid var(--separator);
  }
  .search {
    flex: 1;
    min-width: 220px;
    display: flex;
    align-items: center;
    gap: 6px;
    background: var(--control);
    border-radius: var(--r-md);
    padding: 0 8px;
    box-shadow: var(--shadow-sm);
    color: var(--secondary);
  }
  .search input {
    all: unset;
    flex: 1;
    padding: 7px 0;
    color: var(--label);
    font-size: 13px;
  }
  .clear {
    all: unset;
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    border-radius: 9px;
    background: var(--fill-strong);
    color: var(--label);
    cursor: pointer;
  }
  .small-seg button {
    font-size: 11.5px;
  }
  .chk {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    margin-left: auto;
  }
  .body {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 170px 300px 1fr;
  }
  .cats,
  .list {
    overflow: auto;
    border-right: 0.5px solid var(--separator);
    padding: 8px 6px;
  }
  .cats button {
    all: unset;
    display: block;
    width: calc(100% - 16px);
    padding: 5px 8px;
    border-radius: var(--r-sm);
    font-size: 12.5px;
    cursor: pointer;
  }
  .cats button:hover {
    background: var(--fill);
  }
  .cats button.on {
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 600;
  }
  .list button {
    all: unset;
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: calc(100% - 20px);
    padding: 7px 10px;
    border-radius: var(--r-md);
    cursor: pointer;
  }
  .list button:hover {
    background: var(--fill);
  }
  .list button.on {
    background: var(--accent);
    color: #fff;
  }
  .list code {
    font: 12px var(--mono);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .lt {
    font-size: 12px;
    opacity: 0.85;
  }
  .meta {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10.5px;
  }
  .simdot {
    display: inline-grid;
    place-items: center;
    width: 15px;
    height: 15px;
    border-radius: 8px;
    background: var(--green);
    color: #fff;
  }
  .list button.on .pf {
    background: rgba(255, 255, 255, 0.22);
    color: #fff;
  }
  .none {
    padding: 12px;
    font-size: 12px;
  }
  .pf {
    font-size: 10.5px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 4px;
    background: var(--fill);
  }
  .pf-ios {
    color: var(--accent);
    background: var(--accent-soft);
  }
  .pf-windows {
    color: var(--teal);
    background: color-mix(in srgb, var(--teal) 16%, transparent);
  }
  .pf-linux {
    color: var(--orange);
    background: color-mix(in srgb, var(--orange) 16%, transparent);
  }
  .pf-macos {
    color: var(--purple);
    background: color-mix(in srgb, var(--purple) 16%, transparent);
  }
  .detail {
    overflow: auto;
    padding: 16px 22px 28px;
    font-size: 13px;
    line-height: 1.55;
  }
  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .tag.mono {
    font-family: var(--mono);
    font-size: 10.5px;
  }
  .tag.exam {
    color: var(--indigo);
  }
  .tag.ok {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--green);
    background: color-mix(in srgb, var(--green) 14%, transparent);
  }
  .tag.dim {
    color: var(--secondary);
  }
  h3 {
    font: 600 20px var(--font-display);
    margin: 10px 0 8px;
  }
  .syntax {
    display: flex;
    align-items: center;
    gap: 6px;
    background: var(--elevated);
    border-radius: var(--r-md);
    padding: 6px 6px 6px 12px;
    box-shadow: var(--shadow-sm);
  }
  .syntax code {
    flex: 1;
    font: 600 13.5px var(--mono);
    color: var(--accent);
    white-space: pre-wrap;
  }
  .lead {
    font-size: 14px;
    font-weight: 500;
    margin: 12px 0 4px;
  }
  .term {
    position: relative;
    background: var(--terminal-bg);
    color: var(--terminal-fg);
    border-radius: var(--r-md);
    box-shadow: var(--shadow-sm);
  }
  .term pre {
    margin: 0;
    padding: 10px 12px;
    font: 12px/1.5 var(--mono);
    overflow-x: auto;
    white-space: pre;
  }
  .term.out pre {
    color: var(--secondary);
  }
  .cp {
    position: absolute;
    top: 4px;
    right: 4px;
  }
  .fields {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
  }
  .fields th {
    text-align: left;
    font: 600 12px var(--mono);
    padding: 5px 12px 5px 0;
    vertical-align: top;
    white-space: nowrap;
    border-bottom: 0.5px solid var(--separator);
  }
  .fields td {
    padding: 5px 0;
    border-bottom: 0.5px solid var(--separator);
  }
  .tips {
    margin: 0;
    padding-left: 18px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chip {
    all: unset;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 14px;
    background: var(--elevated);
    box-shadow: var(--shadow-sm);
    font-size: 12px;
    cursor: pointer;
  }
  .chip code {
    font: 11.5px var(--mono);
  }
  .chip:hover {
    box-shadow: 0 0 0 2px var(--accent);
  }
  .chip.lesson {
    color: var(--indigo);
  }
  .detail :global(.dia) {
    margin-top: 14px;
  }
  .back {
    margin: -6px 0 6px -8px;
  }
  .back :global(svg) {
    transform: rotate(180deg);
  }
  /* Under the "large" width: no category column. */
  :global(html[data-width="expanded"]) .body,
  :global(html[data-width="medium"]) .body,
  :global(html[data-width="compact"]) .body {
    grid-template-columns: 260px 1fr;
  }
  :global(html[data-width="expanded"]) .cats,
  :global(html[data-width="medium"]) .cats,
  :global(html[data-width="compact"]) .cats {
    display: none;
  }
  /* Phone layout, medium and short windows: full screen, one column at a time. */
  :global(html[data-nav="bottom"]) .win,
  :global(html[data-width="compact"]) .win,
  :global(html[data-width="medium"]) .win,
  :global(html[data-height="short"]) .win,
  :global(html[data-height="very-short"]) .win {
    width: 100vw;
    height: 100%;
    border-radius: 0;
    padding: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left);
  }
  :global(html[data-nav="bottom"]) .body,
  :global(html[data-width="compact"]) .body,
  :global(html[data-width="medium"]) .body,
  :global(html[data-height="short"]) .body,
  :global(html[data-height="very-short"]) .body {
    grid-template-columns: 1fr;
  }
  :global(html[data-nav="bottom"]) .detail,
  :global(html[data-width="compact"]) .detail,
  :global(html[data-width="medium"]) .detail,
  :global(html[data-height="short"]) .detail,
  :global(html[data-height="very-short"]) .detail {
    display: none;
  }
  :global(html[data-nav="bottom"]) .body.detail-open .list,
  :global(html[data-width="compact"]) .body.detail-open .list,
  :global(html[data-width="medium"]) .body.detail-open .list,
  :global(html[data-height="short"]) .body.detail-open .list,
  :global(html[data-height="very-short"]) .body.detail-open .list {
    display: none;
  }
  :global(html[data-nav="bottom"]) .body.detail-open .detail,
  :global(html[data-width="compact"]) .body.detail-open .detail,
  :global(html[data-width="medium"]) .body.detail-open .detail,
  :global(html[data-height="short"]) .body.detail-open .detail,
  :global(html[data-height="very-short"]) .body.detail-open .detail {
    display: block;
  }
  :global(html[data-nav="bottom"]) .chk,
  :global(html[data-width="compact"]) .chk,
  :global(html[data-width="medium"]) .chk,
  :global(html[data-height="short"]) .chk,
  :global(html[data-height="very-short"]) .chk {
    margin-left: 0;
  }
</style>
