<script lang="ts">
  import { iconUrl } from "../appIcon";
  import { updater } from "../../update/updater.svelte";
  import { prefs, savePrefs } from "../prefs.svelte";
  import { copyDiagnostics, reportProblem } from "../diagnostics";
  import { app } from "../state.svelte";
  import Icon from "./Icon.svelte";

  const VERSION = __APP_VERSION__;
  const s = $derived(updater.settings);
  const info = $derived(updater.info);
  const v = $derived(updater.verification);

  function changed() {
    savePrefs();
    updater.schedule();
  }

  function when(t: number | null) {
    if (!t) return "Never";
    const mins = Math.round((Date.now() - t) / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins} min ago`;
    return new Date(t).toLocaleString();
  }

  function size(n: number) {
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  }

  const actionLabel = $derived.by(() => {
    switch (info?.method) {
      case "command":
      case "portal":
        return "Update now";
      case "handoff":
        return ({ snap: "Open the Snap Store", "f-droid": "Update in F-Droid", obtainium: "Update in Obtainium", "ios-sideload": "Update in SideStore / AltStore" } as Record<string, string>)[info.kind] ?? "Open a terminal to update";
      case "store":
        return `Open ${info.label}`;
      case "apk":
        return updater.status === "ready" ? "Install update" : "Update now";
      case "reload":
        return updater.status === "ready" ? "Reload to update" : "Update now";
      default:
        return updater.status === "ready" ? "Install and restart" : "Update now";
    }
  });

  async function copyDiag() {
    await copyDiagnostics();
    app.toast("Diagnostics copied. They contain no lab data, names or addresses.", "success");
  }

  async function copyCommand() {
    if (info?.command) {
      await navigator.clipboard.writeText(info.command);
      app.toast("Command copied", "success");
    }
  }
</script>

<div class="about">
  <img class="logo-img" src={iconUrl(prefs.appIcon)} alt="" width="72" height="72" />
  <h2>OpenPacketLab</h2>
  <p class="muted">Version {VERSION}{#if info} · {info.label}{/if}</p>
</div>

<div class="section-title">Updates</div>
<div class="group">
  <div class="row">
    <span class="label">
      {#if updater.status === "checking"}Checking for updates…
      {:else if updater.status === "up-to-date"}OpenPacketLab is up to date
      {:else if updater.available}Version {updater.available.version} is available
      {:else}Last checked: {when(s.lastCheck)}{/if}
      {#if updater.status !== "idle" && updater.status !== "checking"}<br /><span class="muted small">Last checked: {when(s.lastCheck)}</span>{/if}
    </span>
    <button class="btn" disabled={updater.status === "checking" || info?.method === "none"} onclick={() => updater.check()}>Check for updates</button>
  </div>

  {#if updater.available}
    <div class="row column">
      <span class="label">What's new in {updater.available.version}</span>
      <div class="notes">{updater.available.notes || "See the release page for details."}</div>
    </div>
    <div class="row">
      <span class="label">
        {#if updater.status === "downloading"}
          Downloading{#if updater.progress?.total} {size(updater.progress.done)} of {size(updater.progress.total)}{/if}…
          <progress max={updater.progress?.total ?? undefined} value={updater.progress?.total ? updater.progress.done : undefined}></progress>
        {:else if updater.status === "ready"}Downloaded and verified. Ready to install.
        {:else if updater.status === "installing"}Installing…
        {:else if updater.status === "running"}Updating with {info?.label}…
        {:else if updater.status === "done"}Updated. Restart to use the new version.
        {:else if info?.method === "handoff" || info?.method === "store"}{info.label} installs updates.
        {:else if info?.method === "apk"}Android will ask you to confirm the update.
        {:else if info?.method === "server" && info.command}This server updates with Docker.{/if}
      </span>
      {#if updater.status === "done"}
        <button class="btn primary" onclick={() => updater.restart()}>Restart now</button>
      {:else}
        <button class="btn primary" disabled={["downloading", "installing", "running"].includes(updater.status)} onclick={() => updater.updateNow()}>{actionLabel}</button>
      {/if}
    </div>
    {#if info?.command && (info.method === "handoff" || info.method === "server" || info.method === "command")}
      <div class="row">
        <code class="cmd">{info.command}</code>
        <button class="btn" onclick={copyCommand} aria-label="Copy the update command"><Icon name="copy" size={14} />Copy</button>
      </div>
    {/if}
  {/if}

  {#if updater.output.length}
    <pre class="output" aria-live="polite">{updater.output.join("\n")}</pre>
  {/if}
  {#if updater.error}
    <div class="row error" role="alert"><Icon name="warning" size={15} /><span>{updater.error}</span></div>
  {/if}
</div>

<div class="group">
  <div class="row">
    <span class="label">Check for updates automatically</span>
    <input type="checkbox" class="switch" bind:checked={s.auto} onchange={changed} disabled={info?.method === "none"} />
  </div>
  {#if s.auto}
    <div class="row">
      <span class="label">How often</span>
      <select class="field" bind:value={s.interval} onchange={changed}>
        <option value="daily">Every day</option>
        <option value="weekly">Every week</option>
        <option value="manual">Only when I check</option>
      </select>
    </div>
    <div class="row">
      <span class="label">When an update is found</span>
      <select class="field" bind:value={s.mode} onchange={changed}>
        <option value="notify">Tell me</option>
        <option value="download">Download it, then ask before installing</option>
      </select>
    </div>
  {/if}
  <div class="row">
    <span class="label">Channel<br /><span class="muted small">Beta gets new features first and may have bugs</span></span>
    <div class="segmented">
      {#each [["stable", "Stable"], ["beta", "Beta"]] as [val, l]}
        <button class:on={s.channel === val} onclick={() => { s.channel = val as "stable"; changed(); }}>{l}</button>
      {/each}
    </div>
  </div>
  {#if updater.canReinstallPrevious}
    <div class="row">
      <span class="label">Problem after an update?<br /><span class="muted small">Your data is backed up before every update</span></span>
      <button class="btn" onclick={() => updater.reinstallPrevious()}>Reinstall previous version</button>
    </div>
  {/if}
</div>

<div class="section-title">Verification</div>
<div class="group">
  <div class="row verify {v?.status ?? 'unknown'}">
    <Icon name={v?.status === "official" ? "check" : v?.status === "mismatch" ? "warning" : "info"} size={16} />
    <span class="label">{v?.detail ?? "Checking…"}</span>
  </div>
  {#if v?.fingerprint}
    <div class="row"><span class="label">Release key</span><code class="fp">{v.fingerprint}</code></div>
  {/if}
</div>

<div class="links">
  <a class="btn" href="https://github.com/Lin8x/OpenPacketLab" target="_blank" rel="noreferrer"><Icon name="github" size={15} />Source code</a>
  <a class="btn" href="https://github.com/Lin8x/OpenPacketLab/blob/main/docs/verify.md" target="_blank" rel="noreferrer">How to verify downloads</a>
  <button class="btn" onclick={copyDiag}>Copy diagnostics</button>
  <button class="btn" title="Opens a new GitHub issue; the diagnostics are copied so you can paste them" onclick={async () => { await reportProblem(); app.toast("Diagnostics copied. Paste them into the issue if you'd like.", "success"); }}>Report a problem…</button>
</div>
<p class="muted small legal">Licensed under the Apache License 2.0. OpenPacketLab is an independent project and is not affiliated with Cisco Systems or Apple. Update checks send no personal data.</p>

<style>
  .about {
    text-align: center;
  }
  .logo-img {
    display: block;
    margin: 0 auto 4px;
  }
  .column {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
  }
  .notes {
    white-space: pre-wrap;
    max-height: 180px;
    overflow: auto;
    font-size: 12.5px;
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--fill, rgba(127, 127, 127, 0.08));
  }
  .output {
    max-height: 160px;
    overflow: auto;
    font-size: 11.5px;
    margin: 6px 12px;
    white-space: pre-wrap;
  }
  .cmd,
  .fp {
    font-size: 12px;
    user-select: all;
    word-break: break-all;
  }
  .error {
    color: var(--red, #d70015);
    gap: 8px;
  }
  .verify {
    gap: 8px;
  }
  .verify.official {
    color: var(--green, #248a3d);
  }
  .verify.mismatch {
    color: var(--red, #d70015);
  }
  progress {
    display: block;
    width: 100%;
    margin-top: 4px;
  }
  .links {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: center;
    margin: 14px 0 6px;
  }
  .legal {
    text-align: center;
  }
</style>
