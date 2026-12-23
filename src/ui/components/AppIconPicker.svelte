<script lang="ts">
  import { app } from "../state.svelte";
  import { prefs, savePrefs } from "../prefs.svelte";
  import { APP_ICONS, ICON_NOTE, applyAppIcon, iconUrl } from "../appIcon";

  async function pick(id: string) {
    const before = prefs.appIcon;
    if (id === before) return;
    prefs.appIcon = id;
    try {
      await applyAppIcon(id, true);
      savePrefs();
    } catch (e) {
      prefs.appIcon = before;
      app.toast(`Couldn't change the app icon: ${e instanceof Error ? e.message : e}`, "error");
    }
  }
</script>

<div class="row picker">
  <span id="app-icon-label">App icon<br /><span class="muted note">{ICON_NOTE}</span></span>
  <div class="icons" role="radiogroup" aria-labelledby="app-icon-label">
    {#each APP_ICONS as i (i.id)}
      <label class:on={prefs.appIcon === i.id}>
        <input type="radio" name="app-icon" value={i.id} checked={prefs.appIcon === i.id} onchange={() => pick(i.id)} />
        <img src={iconUrl(i.id)} alt="" width="60" height="60" />
        <span>{i.name}</span>
      </label>
    {/each}
  </div>
</div>

<style>
  .picker {
    display: block !important;
    padding: 10px 12px !important;
  }
  .note {
    font-size: 11px;
  }
  .icons {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(66px, 1fr));
    gap: 4px;
    margin-top: 8px;
  }
  label {
    display: grid;
    justify-items: center;
    padding: 4px 0 5px;
    border-radius: 10px;
    font-size: 11px;
    color: var(--secondary);
  }
  label.on {
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 600;
  }
  label:has(:focus-visible) {
    outline: 3px solid color-mix(in srgb, var(--accent) 50%, transparent);
  }
  input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }
</style>
