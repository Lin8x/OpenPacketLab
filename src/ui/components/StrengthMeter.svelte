<script lang="ts">
  // A passphrase strength bar with a hint. Used wherever the app asks for a new passphrase.
  import { passphraseStrength } from "../../backup/strength";

  let { value = "" }: { value?: string } = $props();
  const s = $derived(passphraseStrength(value));
  const COLORS = ["var(--red)", "var(--red)", "var(--orange)", "var(--green)", "var(--green)"];
</script>

{#if value}
  <div class="meter" role="status" aria-live="polite">
    <div class="bars" aria-hidden="true">
      {#each [0, 1, 2, 3] as i (i)}
        <span style:background={i < Math.max(1, s.score) ? COLORS[s.score] : "var(--fill-strong)"}></span>
      {/each}
    </div>
    <span class="small"><strong>{s.label}</strong>{#if s.hint}. {s.hint}{/if}</span>
  </div>
{/if}

<style>
  .meter {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 2px 12px 8px;
  }
  .bars {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4px;
  }
  .bars span {
    height: 4px;
    border-radius: 2px;
  }
  .small {
    font-size: 12px;
    color: var(--secondary);
  }
</style>
