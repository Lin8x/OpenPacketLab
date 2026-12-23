<script lang="ts">
  import Tile from "./Tile.svelte";
  import { sync, defaultDeviceName } from "../../sync/client.svelte";
  import type { LinkedDevice, ServerInfo } from "../../sync/http";
  import type { Conflict } from "../../sync/ops";
  import { app } from "../state.svelte";

  let url = $state(typeof location !== "undefined" && location.protocol.startsWith("http") ? location.origin : "");
  let name = $state("");
  let password = $state("");
  let deviceName = $state(defaultDeviceName());
  let info = $state<ServerInfo | null>(null);
  let busy = $state(false);
  let message = $state<string | null>(null);
  let devices = $state<LinkedDevice[]>([]);

  // Served by an OpenPacketLab server? Then offer it straight away.
  $effect(() => {
    if (!sync.connected && url && !info) sync.probe(url).then((i) => (info = i)).catch(() => {});
  });

  $effect(() => {
    if (sync.connected) loadDevices();
  });

  async function loadDevices() {
    try {
      devices = await sync.devices();
    } catch {
      devices = [];
    }
  }

  async function check() {
    message = null;
    busy = true;
    try {
      info = await sync.probe(url);
    } catch (e) {
      info = null;
      message = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }

  async function go(how: "login" | "signup" | "sso") {
    message = null;
    busy = true;
    try {
      await sync.signIn(how, url, name, password, deviceName.trim() || defaultDeviceName());
      password = "";
      app.toast("Sync is on. This lab and your synced labs stay up to date on every device.", "success");
    } catch (e) {
      message = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }

  function when(t: number | null) {
    if (!t) return "Not yet";
    const mins = Math.round((Date.now() - t) / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins} min ago`;
    return new Date(t).toLocaleString();
  }

  function seen(s: number) {
    return when(s * 1000);
  }

  function show(v: unknown): string {
    if (v === null || v === undefined) return "(removed)";
    const s = typeof v === "string" ? v : JSON.stringify(v);
    return s.length > 120 ? s.slice(0, 117) + "…" : s;
  }

  function what(c: Conflict) {
    const lab = sync.labs.find((l) => l.id === c.lab)?.name ?? "A lab";
    const thing = c.entity === "lab" ? "the lab" : `${c.entity} ${c.key}`;
    return `${lab}: ${c.field} of ${thing}`;
  }

  const statusText = $derived(
    {
      off: "Off",
      idle: sync.pending ? `${sync.pending} change${sync.pending > 1 ? "s" : ""} waiting to send` : "Up to date",
      syncing: "Syncing…",
      offline: `Offline. ${sync.pending} change${sync.pending === 1 ? "" : "s"} will send when you're back online.`,
      error: sync.error ?? "Sync failed",
    }[sync.status],
  );
</script>

<h2 class="tiled"><Tile section="sync" size={26} />Sync</h2>
{#if !sync.connected}
  <p class="muted">Keep your labs the same on all your devices through an OpenPacketLab server: your own (see the self-hosting guide) or one someone runs for you. Everything still works offline, and changes are sent when you're back online. Sync is off until you sign in.</p>
  <div class="group">
    <div class="row">
      <label class="label" for="sync-url">Server</label>
      <input id="sync-url" class="field" style="width:260px" placeholder="lab.example.com" bind:value={url} onchange={() => (info = null)} autocomplete="url" />
      <button class="btn" disabled={busy || !url} onclick={check}>Check</button>
    </div>
    {#if info}
      <div class="row"><span class="muted small">OpenPacketLab server {info.version}{info.sso ? " · single sign-on" : ""}{info.signup ? " · new accounts allowed" : ""}</span></div>
      <div class="row"><label class="label" for="sync-name">Name</label><input id="sync-name" class="field" style="width:220px" bind:value={name} autocomplete="username" /></div>
      <div class="row"><label class="label" for="sync-pw">Password</label><input id="sync-pw" class="field" style="width:220px" type="password" bind:value={password} autocomplete={info.signup ? "new-password" : "current-password"} /></div>
      <div class="row"><label class="label" for="sync-dev">This device</label><input id="sync-dev" class="field" style="width:220px" bind:value={deviceName} /></div>
    {/if}
  </div>
  {#if message}<p class="error" role="alert">{message}</p>{/if}
  <div class="foot">
    {#if info?.sso}<button class="btn" disabled={busy} onclick={() => go("sso")}>Sign in with single sign-on</button>{/if}
    <span style="flex:1"></span>
    {#if info?.signup}<button class="btn" disabled={busy || !name || password.length < 8} onclick={() => go("signup")}>Create account</button>{/if}
    <button class="btn primary" disabled={busy || !info || !name || !password} onclick={() => go("login")}>Sign in</button>
  </div>
{:else}
  <div class="group">
    <div class="row"><span class="label">Account</span><span class="value">{sync.saved?.user} on {sync.saved?.server}</span></div>
    <div class="row"><span class="label">Status</span><span class="value" aria-live="polite">{statusText}</span></div>
    <div class="row"><span class="label">Last synced</span><span class="value">{when(sync.lastSync)}</span><button class="btn" disabled={sync.status === "syncing"} onclick={() => sync.syncNow()}>Sync now</button></div>
  </div>

  {#if sync.conflicts.length}
    <div class="section-title">Changes that clashed</div>
    <p class="muted small">These were changed on two devices before they synced. The newer change was kept; choose the other one to use it instead.</p>
    <div class="group">
      {#each sync.conflicts as c (c.id)}
        <div class="row conflict">
          <div class="cmain">
            <b>{what(c)}</b>
            <span class="muted small">Kept: {show(c.kept)}</span>
            <span class="muted small">Other device: {show(c.other)}</span>
          </div>
          <button class="btn" onclick={() => sync.resolve(c.id, false)}>Keep</button>
          <button class="btn" onclick={() => sync.resolve(c.id, true)}>Use the other</button>
        </div>
      {/each}
    </div>
  {/if}

  <div class="section-title">Linked devices</div>
  <div class="group">
    {#each devices as d (d.id)}
      <div class="row">
        <span class="label">{d.name}{d.current ? " (this device)" : ""}<br /><span class="muted small">Last seen {seen(d.lastSeen)}</span></span>
        <button class="btn danger" onclick={async () => { await sync.revoke(d.id); await loadDevices(); }}>{d.current ? "Sign out" : "Remove"}</button>
      </div>
    {:else}
      <div class="row"><span class="muted small">Can't list devices while offline.</span></div>
    {/each}
  </div>
  <div class="foot">
    <button class="btn" onclick={() => sync.signOut()}>Turn off sync on this device</button>
    <span style="flex:1"></span>
    <button class="btn primary" onclick={() => (app.sheet = null)}>Done</button>
  </div>
{/if}

<style>
  .foot {
    display: flex;
    gap: 8px;
    margin-top: 16px;
    align-items: center;
  }
  .error {
    color: var(--red);
    margin: 8px 0 0;
  }
  .conflict {
    align-items: flex-start;
    gap: 8px;
  }
  .cmain {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
</style>
