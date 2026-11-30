<script lang="ts">
  import type { QuizQuestion } from "../../../learn/types";
  import { learn } from "../../../learn/store.svelte";
  import Rich from "./Rich.svelte";

  let { lessonId, questions }: { lessonId: string; questions: QuizQuestion[] } = $props();

  let picked = $state<(number | null)[]>([]);
  let checked = $state(false);

  $effect(() => {
    // Reset when the lesson changes.
    void lessonId;
    picked = questions.map(() => null);
    checked = false;
  });

  const score = $derived(questions.reduce((a, q, i) => a + (picked[i] === q.answer ? 1 : 0), 0));
  const answered = $derived(picked.filter((p) => p !== null).length);
  const best = $derived(learn.saved.quiz[lessonId]);

  function check() {
    checked = true;
    learn.setQuiz(lessonId, Math.round((score / questions.length) * 100));
    if (score === questions.length && !learn.isDone(lessonId)) learn.toggleDone(lessonId);
  }
  function retry() {
    picked = questions.map(() => null);
    checked = false;
  }
</script>

<section class="quiz" aria-label="Check your understanding">
  <div class="qhead">
    <h3>Check your understanding</h3>
    {#if best !== undefined}<span class="best">Best score {best}%</span>{/if}
  </div>
  {#each questions as q, i}
    <fieldset class="q">
      <legend><span class="n">{i + 1}</span><Rich text={q.q} /></legend>
      <div class="choices">
        {#each q.choices as c, ci}
          <label class="choice" class:right={checked && ci === q.answer} class:wrong={checked && picked[i] === ci && ci !== q.answer}>
            <input type="radio" name="q-{lessonId}-{i}" value={ci} disabled={checked} checked={picked[i] === ci} onchange={() => (picked[i] = ci)} />
            <span><Rich text={c} /></span>
          </label>
        {/each}
      </div>
      {#if checked}
        <p class="why" class:ok={picked[i] === q.answer}>{picked[i] === q.answer ? "Correct." : "Not quite."} <Rich text={q.why} /></p>
      {/if}
    </fieldset>
  {/each}
  <div class="qfoot">
    {#if checked}
      <b class:perfect={score === questions.length}>{score} of {questions.length} correct</b>
      {#if score === questions.length}<span class="muted">Lesson marked complete.</span>{/if}
      <button class="btn" onclick={retry}>Try again</button>
    {:else}
      <span class="muted">{answered} of {questions.length} answered</span>
      <button class="btn primary" disabled={answered < questions.length} onclick={check}>Check answers</button>
    {/if}
  </div>
</section>

<style>
  .quiz {
    margin-top: 28px;
    padding: 16px 18px;
    border-radius: 12px;
    background: var(--elevated);
    box-shadow: var(--shadow-sm);
  }
  .qhead {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
  }
  h3 {
    margin: 0 0 6px;
    font: 600 16px var(--font-display);
  }
  .best {
    font-size: 12px;
    color: var(--secondary);
  }
  .q {
    border: none;
    margin: 14px 0 0;
    padding: 0;
  }
  legend {
    display: flex;
    gap: 8px;
    font-weight: 600;
    padding: 0;
    margin-bottom: 6px;
  }
  .n {
    flex: none;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 11px;
    display: grid;
    place-items: center;
  }
  .choices {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-left: 28px;
  }
  .choice {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    border-radius: 8px;
    background: var(--fill);
    cursor: pointer;
  }
  .choice:hover {
    background: var(--fill-strong);
  }
  .choice.right {
    background: color-mix(in srgb, var(--green) 22%, transparent);
  }
  .choice.wrong {
    background: color-mix(in srgb, var(--red) 20%, transparent);
  }
  .why {
    margin: 6px 0 0 28px;
    font-size: 12.5px;
    color: var(--secondary);
  }
  .qfoot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
    margin-top: 16px;
  }
  .qfoot b.perfect {
    color: var(--green);
  }
  .muted {
    color: var(--secondary);
    font-size: 12px;
  }
</style>
