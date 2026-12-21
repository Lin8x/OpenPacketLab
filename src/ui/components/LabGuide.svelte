<script lang="ts">
  import { app } from "../state.svelte";
  import { lessonLinks } from "../lessonLinks";
  import Icon from "./Icon.svelte";
  import { layout } from "../layout.svelte";
  import { untrack } from "svelte";

  const g = $derived(app.guide);
  let done = $state<boolean[]>([]);
  let hints = $state(0);
  let showSolution = $state(false);
  let showWhy = $state(false);
  let forGuide: unknown = null;
  $effect(() => {
    if (g !== forGuide) {
      forGuide = g;
      done = g ? g.tasks.map(() => false) : [];
      hints = 0;
      showSolution = false;
      showWhy = false;
    }
  });
  // Very short windows (split screen top and bottom): the guide is a secondary
  // panel, so it folds to its pill first, and comes back when there is room.
  let foldedForSize = false;
  $effect(() => {
    const tight = layout.veryShort;
    untrack(() => {
      if (tight && app.guideOpen) {
        app.guideOpen = false;
        foldedForSize = true;
      } else if (!tight && foldedForSize) {
        foldedForSize = false;
        app.guideOpen = true;
      }
    });
  });
  const count = $derived(done.filter(Boolean).length);
</script>

{#if g}
  {#if app.guideOpen}
    <aside class="guide" class:compact={layout.compact} aria-label="Lab guide">
      <header>
        <Icon name="doc" size={15} />
        <b>{app.name}</b>
        <button class="btn plain icon" title="Hide guide" aria-label="Hide guide" onclick={() => (app.guideOpen = false)}><Icon name="close" size={14} /></button>
      </header>
      <div class="body scroll">
        {#if g.objectives?.length}
          <div class="tags">{#each g.objectives as o}<span class="tag">{o}</span>{/each}</div>
        {/if}
        <p class="goal">{g.goal}</p>
        {#if g.explain}
          <button class="linkbtn" onclick={() => (showWhy = !showWhy)}>{showWhy ? "Hide" : "Show"} the concept</button>
          {#if showWhy}<p class="explain">{g.explain}</p>{/if}
        {/if}
        <div class="section-title">Tasks <span class="muted">{count}/{g.tasks.length}</span></div>
        <ol class="tasks">
          {#each g.tasks as t, i}
            <li class:done={done[i]}>
              <label><input type="checkbox" bind:checked={done[i]} /><span>{t}</span></label>
            </li>
          {/each}
        </ol>
        {#if g.hints?.length}
          <div class="section-title">Hints</div>
          {#each g.hints.slice(0, hints) as h}<p class="hint">{h}</p>{/each}
          {#if hints < g.hints.length}<button class="btn" onclick={() => hints++}>Show {hints ? "another" : "a"} hint</button>{/if}
        {/if}
        {#if g.solution?.length}
          <div class="section-title">Solution</div>
          {#if showSolution}
            <ul class="solution">{#each g.solution as s}<li>{s}</li>{/each}</ul>
          {:else}
            <button class="btn" onclick={() => (showSolution = true)}>Show solution</button>
          {/if}
        {/if}
        {#if g.lesson && lessonLinks.has(g.lesson)}
          <button class="btn plain lesson" onclick={() => lessonLinks.open(g.lesson!)}><Icon name="book" size={14} />Read the lesson</button>
        {/if}
      </div>
    </aside>
  {:else}
    <button class="pill" class:compact={layout.compact} onclick={() => (app.guideOpen = true)}><Icon name="doc" size={14} />Lab guide</button>
  {/if}
{/if}

<style>
  .guide {
    position: absolute;
    top: 12px;
    right: 12px;
    width: 320px;
    max-height: calc(100% - 70px);
    display: flex;
    flex-direction: column;
    background: var(--elevated);
    border: 1px solid var(--separator);
    border-radius: 12px;
    box-shadow: var(--shadow);
    color: var(--label);
    z-index: 20;
    font-size: 13px;
  }
  /* Very wide windows: room for a wider guide with shorter, readable lines. */
  :global(html[data-width="extra"]) .guide:not(.compact) {
    width: 380px;
    font-size: 14px;
  }
  /* Short windows: the guide keeps clear of the status bar and scrolls. */
  :global(html[data-height="short"]) .guide:not(.compact) {
    top: 8px;
    max-height: calc(100% - 44px);
  }
  /* Phones: a card along the bottom of the canvas, so the topology stays visible above it. */
  .guide.compact {
    top: auto;
    bottom: 42px;
    left: max(8px, var(--safe-left));
    right: max(8px, var(--safe-right));
    width: auto;
    max-height: min(42%, 360px);
  }
  .pill.compact {
    top: auto;
    bottom: 46px;
    right: auto;
    left: max(12px, var(--safe-left));
    padding: 9px 14px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 10px 8px 14px;
    border-bottom: 1px solid var(--separator);
  }
  header b {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .body {
    padding: 10px 14px 14px;
    overflow: auto;
  }
  .goal {
    margin: 6px 0 8px;
    line-height: 1.45;
  }
  .explain,
  .hint {
    margin: 6px 0;
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--fill);
    line-height: 1.45;
  }
  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .tag {
    font-size: 11px;
    padding: 1px 7px;
    border-radius: 99px;
    background: var(--accent-soft);
    color: var(--accent);
  }
  .tasks {
    margin: 4px 0 8px;
    padding-left: 0;
    list-style: none;
  }
  .tasks li {
    margin: 4px 0;
  }
  .tasks label {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    line-height: 1.4;
    cursor: pointer;
  }
  .tasks input {
    margin-top: 2px;
  }
  .tasks li.done span {
    opacity: 0.55;
    text-decoration: line-through;
  }
  .solution {
    margin: 4px 0 8px;
    padding-left: 18px;
    line-height: 1.45;
  }
  .linkbtn {
    background: none;
    border: 0;
    padding: 0;
    color: var(--accent);
    cursor: pointer;
    font: inherit;
  }
  .lesson {
    margin-top: 10px;
  }
  .pill {
    position: absolute;
    top: 12px;
    right: 12px;
    z-index: 20;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: 99px;
    border: 1px solid var(--separator);
    background: var(--elevated);
    color: inherit;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
    box-shadow: var(--shadow-sm);
  }
</style>
