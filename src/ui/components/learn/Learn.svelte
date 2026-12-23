<script lang="ts">
  import { MODULES, LESSONS, ORDER, moduleOf, lessonText, type Lesson } from "../../../learn";
  import { learn, openLesson, closeLearn } from "../../../learn/store.svelte";
  import { crossLinks } from "../../../learn/links";
  import { SAMPLES } from "../../samples";
  import { loadSample } from "../../actions";
  import { app } from "../../state.svelte";
  import Icon from "../Icon.svelte";
  import Tile from "../Tile.svelte";
  import Diagram from "./Diagram.svelte";
  import Rich from "./Rich.svelte";
  import Quiz from "./Quiz.svelte";

  let content = $state<HTMLElement | null>(null);
  let navOpen = $state(false);

  const lesson = $derived(learn.lesson ? LESSONS.get(learn.lesson) ?? null : null);
  const mod = $derived(lesson ? moduleOf(lesson.id) : undefined);
  const idx = $derived(lesson ? ORDER.indexOf(lesson.id) : -1);
  const prev = $derived(idx > 0 ? LESSONS.get(ORDER[idx - 1]) : undefined);
  const next = $derived(idx >= 0 && idx < ORDER.length - 1 ? LESSONS.get(ORDER[idx + 1]) : undefined);
  const prog = $derived.by(() => {
    void learn.saved.done;
    return learn.progress();
  });

  const searchIndex = new Map<string, string>([...LESSONS.values()].map((l) => [l.id, lessonText(l)]));
  function visible(l: Lesson) {
    if (learn.track !== "all" && !l.tracks.includes(learn.track)) return false;
    const q = learn.query.trim().toLowerCase();
    return !q || q.split(/\s+/).every((w) => searchIndex.get(l.id)!.includes(w));
  }

  const labs = $derived(lesson ? (lesson.labs ?? []).map((id) => SAMPLES.find((s) => s.id === id)).filter((s) => !!s) : []);
  const commands = $derived(lesson && crossLinks.cheatsheetHas ? (lesson.commands ?? []).filter((c) => crossLinks.cheatsheetHas!(c)) : []);
  const related = $derived(lesson ? (lesson.related ?? []).map((id) => LESSONS.get(id)).filter((l) => !!l) : []);
  const resume = $derived(learn.saved.last ? LESSONS.get(learn.saved.last) : undefined);

  function go(id: string | null) {
    openLesson(id);
    navOpen = false;
    content?.scrollTo({ top: 0 });
  }

  async function openLab(id: string) {
    if (app.dirty && app.net.devices.size) await app.backupNow("Before opening a lab from Learn");
    loadSample(id);
    closeLearn();
  }

  function onKey(e: KeyboardEvent) {
    if (!learn.open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (navOpen) navOpen = false;
      else closeLearn();
    }
  }

  const calloutTitle = { tip: "Try it", exam: "Exam tip", warn: "Watch out", cisco: "CCNA note" } as const;
  const calloutIcon = { tip: "sparkle", exam: "graduation", warn: "warning", cisco: "book" } as const;
</script>

<svelte:window onkeydown={onKey} />

{#if learn.open}
  <div class="learn" role="dialog" aria-modal="true" aria-label="Learn networking">
    <header class="top">
      <button class="btn plain icon navbtn" aria-label="Show lessons" onclick={() => (navOpen = !navOpen)}><Icon name="list" /></button>
      <button class="brand" onclick={() => go(null)}><Tile section="learn" size={24} />Learn</button>
      <span class="sub">Network+ and CCNA</span>
      <div class="spacer"></div>
      <div class="progress" title="{prog.done} of {prog.total} lessons complete">
        <div class="bar"><div style="width: {(prog.done / prog.total) * 100}%"></div></div>
        <span>{prog.done}/{prog.total}</span>
      </div>
      <button class="btn plain icon" aria-label="Close" title="Close (Esc)" onclick={closeLearn}><Icon name="close" /></button>
    </header>

    <div class="body">
      <nav class="nav" class:open={navOpen} aria-label="Lessons">
        <div class="search">
          <Icon name="search" size={14} />
          <input placeholder="Search lessons" bind:value={learn.query} aria-label="Search lessons" />
        </div>
        <div class="segmented tracks" role="radiogroup" aria-label="Exam track">
          {#each [["all", "All"], ["Network+", "Network+"], ["CCNA", "CCNA"]] as [v, label]}
            <button role="radio" aria-checked={learn.track === v} class:on={learn.track === v} onclick={() => (learn.track = v as typeof learn.track)}>{label}</button>
          {/each}
        </div>
        <div class="scroll list">
          {#each MODULES as m}
            {@const items = m.lessons.filter(visible)}
            {#if items.length}
              <div class="mhead"><Icon name={m.icon} size={13} />{m.title}<span>{learn.moduleProgress(m.id)}/{m.lessons.length}</span></div>
              {#each items as l}
                <button class="litem" class:on={lesson?.id === l.id} onclick={() => go(l.id)}>
                  <span class="chk" class:done={learn.isDone(l.id)}>{#if learn.isDone(l.id)}<Icon name="check" size={11} stroke={2.6} />{/if}</span>
                  <span class="lt">{l.title}</span>
                </button>
              {/each}
            {/if}
          {/each}
          {#if !MODULES.some((m) => m.lessons.some(visible))}
            <p class="empty">No lessons match “{learn.query}”.</p>
          {/if}
        </div>
      </nav>

      <main class="scroll content" bind:this={content}>
        {#if !lesson}
          <div class="home">
            <h1>Learn networking</h1>
            <p class="lede">Short lessons for CompTIA Network+ (N10-009) and Cisco CCNA (200-301), with diagrams, exam tips and quizzes. Each lesson links to labs you can open right here and try for yourself.</p>
            <div class="cta">
              {#if resume}
                <button class="btn primary lg" onclick={() => go(resume.id)}><Icon name="play" size={14} />Continue “{resume.title}”</button>
              {:else}
                <button class="btn primary lg" onclick={() => go(ORDER[0])}><Icon name="play" size={14} />Start with the OSI model</button>
              {/if}
              <button class="btn lg" onclick={() => go("subnetting")}>Practise subnetting</button>
              <button class="btn lg" onclick={() => go("troubleshooting")}>Troubleshooting method</button>
            </div>
            <div class="mgrid">
              {#each MODULES as m, i}
                {@const done = learn.moduleProgress(m.id)}
                <button class="mcard" onclick={() => go(m.lessons[0].id)}>
                  <div class="mtop"><span class="micon"><Icon name={m.icon} size={18} /></span><span class="mnum">Module {i + 1}</span></div>
                  <b>{m.title}</b>
                  <span class="muted">{m.blurb}</span>
                  <div class="mfoot">
                    <span>{m.lessons.length} lessons · {m.lessons.reduce((a, l) => a + l.minutes, 0)} min</span>
                    <div class="mini"><div style="width: {(done / m.lessons.length) * 100}%"></div></div>
                  </div>
                </button>
              {/each}
            </div>
            <p class="fine">Network+ is a trademark of CompTIA. CCNA and Cisco IOS are trademarks of Cisco Systems. OpenPacketLab is not affiliated with either; these lessons are original study notes, so always check the current official exam objectives.</p>
          </div>
        {:else}
          <article class="lesson">
            <div class="crumb">
              <button onclick={() => go(null)}>Learn</button><Icon name="chevronRight" size={11} /><span>{mod?.title}</span>
            </div>
            <h1>{lesson.title}</h1>
            <div class="meta">
              {#each lesson.tracks as t}<span class="tag" class:ccna={t === "CCNA"}>{t}</span>{/each}
              <span class="muted"><Icon name="clock" size={12} />{lesson.minutes} min</span>
              {#if lesson.objectives?.length}<span class="muted obj" title="Exam objectives">{lesson.objectives.join(" · ")}</span>{/if}
            </div>
            <p class="lede"><Rich text={lesson.summary} /></p>

            {#each lesson.blocks as b}
              {#if b.t === "p"}
                <p><Rich text={b.text} /></p>
              {:else if b.t === "h"}
                <h2>{b.text}</h2>
              {:else if b.t === "list"}
                {#if b.ordered}
                  <ol>{#each b.items as it}<li><Rich text={it} /></li>{/each}</ol>
                {:else}
                  <ul>{#each b.items as it}<li><Rich text={it} /></li>{/each}</ul>
                {/if}
              {:else if b.t === "table"}
                <div class="tablewrap">
                  <table>
                    {#if b.caption}<caption>{b.caption}</caption>{/if}
                    <thead><tr>{#each b.head as h}<th>{h}</th>{/each}</tr></thead>
                    <tbody>
                      {#each b.rows as r}<tr>{#each r as c}<td><Rich text={c} /></td>{/each}</tr>{/each}
                    </tbody>
                  </table>
                </div>
              {:else if b.t === "diagram"}
                <figure class="diagram">
                  <Diagram d={b.d} />
                  {#if b.caption}<figcaption>{b.caption}</figcaption>{/if}
                </figure>
              {:else if b.t === "callout"}
                <aside class="callout {b.kind}">
                  <div class="ctitle"><Icon name={calloutIcon[b.kind]} size={14} />{calloutTitle[b.kind]}</div>
                  <div><Rich text={b.text} /></div>
                </aside>
              {:else if b.t === "code"}
                <figure class="code">
                  {#if b.caption}<figcaption>{b.caption}</figcaption>{/if}
                  <pre>{b.text}</pre>
                </figure>
              {/if}
            {/each}

            {#if lesson.terms?.length}
              <h2>Key terms</h2>
              <dl class="terms">
                {#each lesson.terms as t}
                  <div><dt>{t.term}</dt><dd><Rich text={t.def} /></dd></div>
                {/each}
              </dl>
            {/if}

            {#if labs.length}
              <h2>Try it in a lab</h2>
              <div class="labs">
                {#each labs as s}
                  <button class="lab" onclick={() => openLab(s.id)}>
                    <span class="lvl lvl-{s.level.toLowerCase()}">{s.level}</span>
                    <b>{s.title}</b>
                    <span class="muted">{s.summary}</span>
                    <span class="open">Open lab <Icon name="chevronRight" size={11} /></span>
                  </button>
                {/each}
              </div>
            {/if}

            {#if commands.length}
              <h2>Commands for this topic</h2>
              <div class="chips">
                {#each commands as c}
                  <button class="chip mono" onclick={() => crossLinks.openCheatsheet?.(c)}><Icon name="terminal" size={12} />{c.replace(/-/g, " ")}</button>
                {/each}
              </div>
            {/if}

            {#if lesson.quiz?.length}
              <Quiz lessonId={lesson.id} questions={lesson.quiz} />
            {/if}

            {#if related.length}
              <h2>Related lessons</h2>
              <div class="chips">
                {#each related as r}
                  <button class="chip" onclick={() => go(r.id)}><Icon name="book" size={12} />{r.title}</button>
                {/each}
              </div>
            {/if}

            <footer class="lfoot">
              <button class="btn" class:done={learn.isDone(lesson.id)} onclick={() => learn.toggleDone(lesson.id)}>
                <Icon name="check" size={14} />{learn.isDone(lesson.id) ? "Completed" : "Mark as complete"}
              </button>
              <div class="pn">
                {#if prev}<button class="btn plain" onclick={() => go(prev.id)}>← {prev.title}</button>{/if}
                {#if next}<button class="btn primary" onclick={() => go(next.id)}>{next.title} →</button>{/if}
              </div>
            </footer>
          </article>
        {/if}
      </main>
    </div>
  </div>
{/if}

<style>
  .learn {
    position: fixed;
    inset: 0;
    z-index: 900;
    padding: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left);
    display: flex;
    flex-direction: column;
    background: var(--window);
    animation: rise 0.18s ease-out;
  }
  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }
  .top {
    height: var(--toolbar-h);
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 12px;
    background: var(--surface);
    border-bottom: 0.5px solid var(--separator);
  }
  .brand {
    all: unset;
    display: flex;
    align-items: center;
    gap: 7px;
    font: 600 16px var(--font-display);
    color: var(--accent);
    cursor: default;
  }
  .sub {
    color: var(--secondary);
    font-size: 12px;
  }
  .spacer {
    flex: 1;
  }
  .progress {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: var(--secondary);
  }
  .bar,
  .mini {
    width: 120px;
    height: 6px;
    border-radius: 3px;
    background: var(--fill-strong);
    overflow: hidden;
  }
  .bar div,
  .mini div {
    height: 100%;
    background: var(--green);
    border-radius: 3px;
    transition: width 0.3s;
  }
  .navbtn {
    display: none;
  }
  .body {
    flex: 1;
    display: flex;
    min-height: 0;
  }
  .nav {
    width: 270px;
    flex: none;
    display: flex;
    flex-direction: column;
    background: var(--surface-solid);
    border-right: 0.5px solid var(--separator);
  }
  .search {
    margin: 10px 10px 6px;
    display: flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 8px;
    border-radius: 7px;
    background: var(--fill);
    color: var(--secondary);
  }
  .search input {
    border: none;
    background: transparent;
    outline: none;
    flex: 1;
    min-width: 0;
    color: var(--label);
    user-select: text;
  }
  .tracks {
    margin: 0 10px 6px;
    display: flex;
  }
  .tracks button {
    flex: 1;
  }
  .list {
    flex: 1;
    padding: 0 8px 14px;
  }
  .mhead {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 14px 6px 4px;
    font-size: 11px;
    font-weight: 600;
    color: var(--secondary);
  }
  .mhead span {
    margin-left: auto;
    font-weight: 500;
  }
  .litem {
    all: unset;
    display: flex;
    align-items: center;
    gap: 8px;
    width: calc(100% - 16px);
    padding: 5px 8px;
    border-radius: 7px;
    font-size: 13px;
  }
  .litem:hover {
    background: var(--fill);
  }
  .litem.on {
    background: var(--accent);
    color: #fff;
  }
  .chk {
    flex: none;
    width: 15px;
    height: 15px;
    border-radius: 50%;
    border: 1.5px solid var(--tertiary);
    display: grid;
    place-items: center;
    color: #fff;
  }
  .chk.done {
    background: var(--green);
    border-color: var(--green);
  }
  .litem.on .chk:not(.done) {
    border-color: rgba(255, 255, 255, 0.7);
  }
  .lt {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .empty {
    color: var(--secondary);
    font-size: 12px;
    padding: 12px;
  }
  .content {
    flex: 1;
    min-width: 0;
    user-select: text;
  }
  .home,
  .lesson {
    max-width: 860px;
    margin: 0 auto;
    padding: 28px 32px 60px;
    line-height: 1.55;
  }
  h1 {
    font: 700 28px/1.2 var(--font-display);
    margin: 0 0 8px;
    letter-spacing: -0.01em;
  }
  h2 {
    font: 600 18px var(--font-display);
    margin: 28px 0 8px;
  }
  .lede {
    font-size: 15px;
    color: var(--secondary);
    margin: 4px 0 16px;
  }
  p {
    margin: 10px 0;
  }
  ul,
  ol {
    margin: 8px 0;
    padding-left: 22px;
  }
  li {
    margin: 4px 0;
  }
  :global(.learn code),
  .mono {
    font-family: var(--mono);
    font-size: 0.92em;
  }
  :global(.learn code) {
    background: var(--fill);
    padding: 1px 5px;
    border-radius: 4px;
  }
  .cta {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 16px 0 26px;
  }
  .btn.lg {
    height: 34px;
    padding: 0 16px;
  }
  .mgrid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 12px;
  }
  .mcard,
  .lab {
    all: unset;
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 14px 16px;
    border-radius: 12px;
    background: var(--elevated);
    box-shadow: var(--shadow-sm);
    font-size: 12.5px;
    line-height: 1.4;
  }
  .mcard:hover,
  .lab:hover {
    box-shadow: 0 0 0 2px var(--accent);
  }
  .mcard b,
  .lab b {
    font-size: 14px;
  }
  .mtop {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .micon {
    width: 32px;
    height: 32px;
    border-radius: 9px;
    display: grid;
    place-items: center;
    background: var(--accent-soft);
    color: var(--accent);
  }
  .mnum {
    font-size: 11px;
    color: var(--secondary);
  }
  .mfoot {
    margin-top: auto;
    padding-top: 6px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 11px;
    color: var(--secondary);
  }
  .mini {
    width: 60px;
    height: 4px;
  }
  .fine {
    margin-top: 28px;
    font-size: 11px;
    color: var(--tertiary);
  }
  .muted {
    color: var(--secondary);
  }
  .crumb {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    color: var(--secondary);
    margin-bottom: 6px;
  }
  .crumb button {
    all: unset;
    color: var(--accent);
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    font-size: 12px;
  }
  .meta .muted {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .tag {
    font-size: 10.5px;
    font-weight: 700;
    padding: 1px 7px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--red) 16%, transparent);
    color: var(--red);
  }
  .tag.ccna {
    background: color-mix(in srgb, var(--teal) 18%, transparent);
    color: var(--teal);
  }
  .tablewrap {
    overflow-x: auto;
    margin: 12px 0;
    border-radius: 10px;
    box-shadow: var(--shadow-sm);
    background: var(--elevated);
  }
  table {
    border-collapse: collapse;
    width: 100%;
    font-size: 12.5px;
    line-height: 1.4;
  }
  caption {
    caption-side: bottom;
    text-align: left;
    font-size: 11.5px;
    color: var(--secondary);
    padding: 6px 12px 8px;
  }
  th {
    text-align: left;
    font-weight: 600;
    background: var(--fill);
    padding: 7px 12px;
    white-space: nowrap;
  }
  td {
    padding: 6px 12px;
    border-top: 0.5px solid var(--separator);
    vertical-align: top;
  }
  td:first-child {
    font-weight: 500;
  }
  figure {
    margin: 16px 0;
  }
  .diagram {
    padding: 16px;
    border-radius: 12px;
    background: var(--elevated);
    box-shadow: var(--shadow-sm);
  }
  figcaption {
    font-size: 12px;
    color: var(--secondary);
    margin-top: 10px;
  }
  .code figcaption {
    margin: 0 0 6px;
  }
  pre {
    margin: 0;
    padding: 12px 14px;
    border-radius: 10px;
    background: var(--terminal-bg);
    color: var(--terminal-fg);
    box-shadow: var(--shadow-sm);
    font: 12px/1.5 var(--mono);
    overflow-x: auto;
    white-space: pre;
  }
  .callout {
    margin: 14px 0;
    padding: 10px 14px;
    border-radius: 10px;
    border-left: 3px solid var(--c);
    background: color-mix(in srgb, var(--c) 10%, transparent);
    font-size: 13px;
  }
  .callout.tip {
    --c: var(--green);
  }
  .callout.exam {
    --c: var(--accent);
  }
  .callout.warn {
    --c: var(--orange);
  }
  .callout.cisco {
    --c: var(--teal);
  }
  .ctitle {
    display: flex;
    align-items: center;
    gap: 6px;
    font-weight: 600;
    color: var(--c);
    margin-bottom: 2px;
  }
  .terms {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 8px;
    margin: 8px 0;
  }
  .terms div {
    padding: 9px 12px;
    border-radius: 9px;
    background: var(--fill);
  }
  dt {
    font-weight: 600;
  }
  dd {
    margin: 2px 0 0;
    font-size: 12.5px;
    color: var(--secondary);
  }
  .labs {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 10px;
  }
  .lab .open {
    margin-top: auto;
    padding-top: 4px;
    display: flex;
    align-items: center;
    gap: 2px;
    color: var(--accent);
    font-weight: 600;
    font-size: 12px;
  }
  .lvl {
    align-self: flex-start;
    font-size: 10px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 4px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    background: var(--fill);
  }
  .lvl-beginner {
    background: color-mix(in srgb, var(--green) 18%, transparent);
    color: var(--green);
  }
  .lvl-intermediate {
    background: color-mix(in srgb, var(--orange) 18%, transparent);
    color: var(--orange);
  }
  .lvl-advanced {
    background: color-mix(in srgb, var(--purple) 18%, transparent);
    color: var(--purple);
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
    gap: 5px;
    padding: 4px 10px;
    border-radius: 14px;
    background: var(--fill);
    font-size: 12.5px;
  }
  .chip:hover {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .lfoot {
    margin-top: 34px;
    padding-top: 16px;
    border-top: 0.5px solid var(--separator);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .lfoot .btn.done {
    background: var(--green);
    color: #fff;
  }
  .pn {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  :global(html[data-width="compact"]) .navbtn,
  :global(html[data-width="medium"]) .navbtn {
    display: inline-flex;
  }
  :global(html[data-width="compact"]) .sub,
  :global(html[data-width="compact"]) .progress .bar,
  :global(html[data-width="medium"]) .sub,
  :global(html[data-width="medium"]) .progress .bar {
    display: none;
  }
  :global(html[data-width="compact"]) .nav,
  :global(html[data-width="medium"]) .nav {
    position: absolute;
    top: var(--toolbar-h);
    bottom: 0;
    left: 0;
    z-index: 2;
    transform: translateX(-100%);
    transition: transform 0.2s;
    box-shadow: var(--shadow);
  }
  :global(html[data-width="compact"]) .nav.open,
  :global(html[data-width="medium"]) .nav.open {
    transform: none;
  }
  :global(html[data-width="compact"]) .home,
  :global(html[data-width="compact"]) .lesson,
  :global(html[data-width="medium"]) .home,
  :global(html[data-width="medium"]) .lesson {
    padding: 20px 16px 48px;
  }
  :global(html[data-width="compact"]) h1,
  :global(html[data-width="medium"]) h1 {
    font-size: 23px;
  }
</style>
