<script lang="ts">
  // The version line at the bottom of the welcome screen: check for, download and install updates
  // without leaving it. The full controls and settings stay in About and updates.
  import { updater } from "../../update/updater.svelte";
  import { app } from "../state.svelte";
  import Icon from "./Icon.svelte";

  const VERSION = __APP_VERSION__;
  const info = $derived(updater.info);
  const busy = $derived(["checking", "downloading", "installing", "running"].includes(updater.status));

  const label = $derived.by(() => {
    switch (updater.status) {
      case "checking":
        return "Checking for updates…";
      case "up-to-date":
        return "Up to date";
      case "downloading": {
        const p = updater.progress;
        return p?.total ? `Downloading… ${Math.round((p.done / p.total) * 100)}%` : "Downloading…";
      }
      case "ready":
        return `Version ${updater.available?.version} is ready to install`;
      case "installing":
        return "Installing…";
      case "running":
        return `Updating with ${info?.label}…`;
      case "done":
        return "Updated. Restart to use the new version.";
      case "error":
        return "The update didn't work";
      default:
        return updater.available ? `Version ${updater.available.version} is available` : "";
    }
  });

  const actionLabel = $derived(info?.method === "store" ? `Open ${info.label}` : info?.method === "handoff" ? "Update…" : updater.status === "ready" ? "Install" : "Update now");
</script>

{#if info?.method !== "none"}
  <div class="wupdate" aria-live="polite">
    <div class="line">
      <span class="muted">Version {VERSION}</span>
      {#if label}<span class:accent={!!updater.available && updater.status !== "error"} class:err={updater.status === "error"} title={updater.error ?? undefined}>· {label}</span>{/if}
    </div>
    <div class="acts">
      {#if updater.status === "done"}
        <button class="btn sm primary" onclick={() => updater.restart()}>Restart now</button>
      {:else if updater.available && updater.status !== "error"}
        <button class="btn sm primary" disabled={busy} onclick={() => updater.updateNow()}><Icon name="download" size={13} />{actionLabel}</button>
      {:else}
        <button class="btn sm" disabled={busy} onclick={() => updater.check()}>Check for updates</button>
      {/if}
      <button class="btn sm plain" onclick={() => (app.sheet = "about")}>Details…</button>
    </div>
  </div>
{/if}

<style>
  .wupdate {
    margin-top: auto;
    padding-top: 18px;
    font-size: 12px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .accent {
    color: var(--accent);
    font-weight: 500;
  }
  .err {
    color: var(--red, #d70015);
  }
  .sm {
    height: 24px;
    padding: 0 10px;
    font-size: 12px;
  }
  .acts {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
</style>
