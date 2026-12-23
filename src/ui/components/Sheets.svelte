<script lang="ts">
  import { app } from "../state.svelte";
  import { prefs, savePrefs } from "../prefs.svelte";
  import { backups, type BackupMeta } from "../storage";
  import SampleGallery from "./SampleGallery.svelte";
  import { newProject, openProject, openRecent } from "../actions";
  import AppIconPicker from "./AppIconPicker.svelte";
  import { iconUrl } from "../appIcon";
  import { isTauri, mod, exportText, basename } from "../platform";
  import Icon from "./Icon.svelte";
  import Tile from "./Tile.svelte";
  import BackupDestinations from "./BackupDestinations.svelte";
  import AboutUpdates from "./AboutUpdates.svelte";
  import WelcomeUpdate from "./WelcomeUpdate.svelte";
  import SyncSettings from "./SyncSettings.svelte";
  import ImageExport from "./ImageExport.svelte";
  import { sync } from "../../sync/client.svelte";
  import { isMobileApp, isIOS } from "../mobile";
  import { openLesson } from "../../learn/store.svelte";
  import StrengthMeter from "./StrengthMeter.svelte";
  import { passphraseStrength, WEAK_BELOW } from "../../backup/strength";

  const VERSION = __APP_VERSION__;
  let list = $state<BackupMeta[]>([]);
  let backupTab = $state<"local" | "destinations">("local");
  let destView = $state<"list" | "add" | "edit">("list");
  let lastSession = $state<BackupMeta | null>(null);

  // The encrypted-export sheet.
  let expPw = $state("");
  let expPw2 = $state("");
  let expMsg = $state("");
  let expWeakOk = "";
  function closeExport() {
    app.exportRequest = null;
    expPw = expPw2 = expMsg = expWeakOk = "";
  }
  function submitExport(req: NonNullable<typeof app.exportRequest>) {
    if (!expPw) return (expMsg = "Enter a passphrase, or choose Export unencrypted.");
    if (expPw !== expPw2) return (expMsg = "The two passphrases don't match.");
    if (passphraseStrength(expPw).score < WEAK_BELOW && expWeakOk !== expPw) {
      expWeakOk = expPw;
      return (expMsg = "This passphrase is weak, so someone with the file could guess it. Choose a stronger one, or press Export encrypted again to use it anyway.");
    }
    const password = expPw;
    closeExport();
    req.resolve({ password });
  }

  $effect(() => {
    if (app.sheet === "backups" || app.sheet === "welcome") {
      backups.list().then((l) => {
        list = l;
        lastSession = l[0] ?? null;
      });
    }
  });

  async function restoreBackup(b: BackupMeta) {
    const data = await backups.load(b.id);
    if (!data) return;
    await app.backupNow("Before restoring a backup");
    app.restore(JSON.parse(data));
    app.projectId = b.projectId;
    app.sheet = null;
    app.toast(`Restored “${b.name}” from ${new Date(b.time).toLocaleString()}`, "success");
  }

  async function exportBackup(b: BackupMeta) {
    const data = await backups.load(b.id);
    if (data) exportText(data, `${b.name}-${new Date(b.time).toISOString().slice(0, 16).replace(/[:T]/g, "-")}.opl`, "application/json");
  }

  async function openSynced(id: string) {
    const p = await sync.project(id);
    if (!p) return;
    if (app.dirty && app.net.devices.size) await app.backupNow("Before opening a synced lab");
    app.restore(p);
    app.projectId = id;
    app.dirty = false;
    app.sheet = null;
  }

  function fmtSize(n: number) {
    return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
  }

  const shortcuts = [
    ["New lab", `${mod}N`],
    ["Open", `${mod}O`],
    ["Save / Save As", `${mod}S / ⇧${mod}S`],
    ["Command palette", `${mod}K`],
    ["Undo / Redo", `${mod}Z / ⇧${mod}Z`],
    ["Duplicate", `${mod}D`],
    ["Select all", `${mod}A`],
    ["Delete selection", "Delete"],
    ["Open selected device", "Return"],
    ["Select tool", "V"],
    ["Connect tool", "C"],
    ["Ping tool", "P"],
    ["Note tool", "N"],
    ["Step simulation", "Space"],
    ["Pan canvas", "Space + drag, or scroll"],
    ["Zoom", `${mod}scroll, ${mod}+ / ${mod}-`],
    ["Zoom to fit", `${mod}0`],
    ["Diagram mode", "D"],
    ["Export image", `⇧${mod}E`],
    ["Cancel", "Esc"],
    ["Terminal: help / complete", "? / Tab"],
    ["Terminal: abort / end", "Ctrl+C / Ctrl+Z"],
  ];
</script>

{#if app.sheet}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="scrim" onclick={(e) => e.target === e.currentTarget && app.sheet !== "welcome" && (app.sheet = null)}>
    <div class="sheet" class:wide={app.sheet === "welcome"} class:medium={app.sheet === "backups" && backupTab === "destinations"} role="dialog" aria-modal="true">
      {#if app.sheet === "welcome"}
        <div class="welcome">
          <div class="hero">
            <img class="logo-img" src={iconUrl(prefs.appIcon)} alt="" width="84" height="84" />
            <h1>OpenPacketLab</h1>
            <p class="muted">Design, configure and watch networks come alive. Free and open source. No account needed.</p>
            <div class="cta">
              <button class="btn primary lg" onclick={newProject}><Icon name="plus" size={16} />New Lab</button>
              <button class="btn lg" onclick={openProject}><Icon name="folder" size={16} />Open…</button>
            </div>
            <button class="resume" onclick={() => { app.sheet = null; openLesson(); }}>
              <Icon name="graduation" size={15} />Learn Network+ and CCNA <span class="muted">· lessons, diagrams and quizzes</span>
            </button>
            {#if lastSession}
              <button class="resume" onclick={() => restoreBackup(lastSession!)}>
                <Icon name="history" size={15} />Resume “{lastSession.name}” <span class="muted">· {new Date(lastSession.time).toLocaleString()}</span>
              </button>
            {/if}
            {#if sync.labs.some((l) => l.id !== app.projectId)}
              <div class="recent">
                <div class="section-title">Synced labs</div>
                {#each sync.labs.filter((l) => l.id !== app.projectId).slice(0, 6) as l (l.id)}
                  <button class="rec" onclick={() => openSynced(l.id)}><Icon name="doc" size={14} />{l.name}<span class="muted">{new Date(l.modified).toLocaleDateString()}</span></button>
                {/each}
              </div>
            {/if}
            {#if isTauri && prefs.recent.length}
              <div class="recent">
                <div class="section-title">Recent</div>
                {#each prefs.recent.slice(0, 5) as r}
                  <button class="rec" onclick={() => openRecent(r.path)}><Icon name="doc" size={14} />{r.name}<span class="muted">{basename(r.path)}</span></button>
                {/each}
              </div>
            {/if}
            <WelcomeUpdate />
          </div>
          <div class="samples">
            <SampleGallery />
            <div class="foot">
              <button class="btn plain" onclick={() => (app.sheet = null)}>Continue with the current lab</button>
            </div>
          </div>
        </div>
      {:else if app.sheet === "backups"}
        <div class="bhead">
          <h2 class="tiled"><Tile section="backups" size={26} />Backups</h2>
          <div class="segmented">
            <button class:on={backupTab === "local"} onclick={() => (backupTab = "local")}>On This Device</button>
            <button class:on={backupTab === "destinations"} onclick={() => (backupTab = "destinations")}>Destinations</button>
          </div>
        </div>
        {#if backupTab === "destinations"}
          <BackupDestinations bind:view={destView} />
          {#if destView !== "edit"}<div class="foot"><span style="flex:1"></span><button class="btn primary" onclick={() => (app.sheet = null)}>Done</button></div>{/if}
        {:else}
        <p class="muted">OpenPacketLab saves your work on this device every {prefs.autosaveSeconds} seconds while you edit, and keeps the last {prefs.backupCount} autosaves per lab plus every version you save. To also send copies to a drive, a server or cloud storage, add a destination.</p>
        <div class="blist scroll">
          {#each list as b}
            <div class="brow">
              <div class="bmain">
                <b>{b.name}</b>
                <span class="muted">{new Date(b.time).toLocaleString()} · {fmtSize(b.size)}{b.projectId === app.projectId ? " · this lab" : ""}</span>
              </div>
              {#if b.label}<span class="tag">{b.label}</span>{/if}
              <button class="btn" onclick={() => restoreBackup(b)}>Restore</button>
              <button class="btn plain icon" title="Export" aria-label="Export" onclick={() => exportBackup(b)}><Icon name="download" size={15} /></button>
              <button class="btn plain icon danger" title="Delete" aria-label="Delete" onclick={async () => { await backups.remove(b.id); list = await backups.list(); }}><Icon name="trash" size={15} /></button>
            </div>
          {:else}
            <div class="nobackups"><img src="./illustrations/parcel.png" alt="" width="96" height="96" /><p class="muted">No backups yet.</p></div>
          {/each}
        </div>
        <div class="foot">
          <button class="btn" onclick={async () => { await app.backupNow("Manual version"); list = await backups.list(); }}>Save a version now</button>
          <span style="flex:1"></span>
          <button class="btn primary" onclick={() => (app.sheet = null)}>Done</button>
        </div>
        {/if}
      {:else if app.sheet === "prefs"}
        <h2>Settings</h2>
        <div class="section-title tiled"><Tile section="appearance" />Appearance</div>
        <div class="group">
          <div class="row"><span class="label">Theme</span>
            <div class="segmented">
              {#each [["system", "Automatic"], ["light", "Light"], ["dark", "Dark"]] as [v, l]}
                <button class:on={prefs.appearance === v} onclick={() => { prefs.appearance = v as "system"; savePrefs(); }}>{l}</button>
              {/each}
            </div>
          </div>
          <AppIconPicker />
          <div class="row"><span class="label">Show grid</span><input type="checkbox" class="switch" bind:checked={prefs.showGrid} onchange={savePrefs} /></div>
          <div class="row"><span class="label">Snap devices to grid</span><input type="checkbox" class="switch" bind:checked={prefs.snapToGrid} onchange={savePrefs} /></div>
          <div class="row"><span class="label">Port labels on links</span><input type="checkbox" class="switch" bind:checked={prefs.showPortLabels} onchange={savePrefs} /></div>
          <div class="row"><span class="label">Link lights</span><input type="checkbox" class="switch" bind:checked={prefs.showLinkLights} onchange={savePrefs} /></div>
          <div class="row"><span class="label">Terminal text size</span><input type="range" min="11" max="18" bind:value={prefs.terminalFontSize} onchange={savePrefs} /><span class="value">{prefs.terminalFontSize} pt</span></div>
        </div>
        <div class="section-title tiled"><Tile section="simulation" />Simulation</div>
        <div class="group">
          <div class="row"><span class="label">Fast spanning tree for new switches<br /><span class="muted small">Ports forward after 3 seconds instead of 30</span></span><input type="checkbox" class="switch" bind:checked={prefs.fastStp} onchange={savePrefs} /></div>
        </div>
        <div class="section-title tiled"><Tile section="backups" />Backups</div>
        <div class="group">
          <div class="row"><span class="label">Autosave every</span><select class="field" bind:value={prefs.autosaveSeconds} onchange={savePrefs}><option value={15}>15 seconds</option><option value={30}>30 seconds</option><option value={60}>1 minute</option><option value={300}>5 minutes</option></select></div>
          {#if isMobileApp}
            <div class="row"><span class="label">Back up only on Wi-Fi</span><input type="checkbox" class="switch" bind:checked={prefs.mobileWifiOnly} onchange={savePrefs} /></div>
            <div class="row"><span class="label">Back up only while charging</span><input type="checkbox" class="switch" bind:checked={prefs.mobileChargingOnly} onchange={savePrefs} /></div>
            <div class="row"><span class="muted small">{isIOS ? "iOS decides when background backups run, usually a few times a day. Missed backups run when you open the app." : "Android runs background backups about every hour when it can. Missed backups run when you open the app."}</span></div>
          {/if}
          <div class="row"><span class="label">Autosaves to keep per lab</span><select class="field" bind:value={prefs.backupCount} onchange={savePrefs}><option value={10}>10</option><option value={30}>30</option><option value={100}>100</option></select></div>
        </div>
        <div class="section-title tiled"><Tile section="sync" />Sync</div>
        <div class="group">
          <div class="row"><span class="label">{sync.connected ? `On: ${sync.saved?.user} on ${sync.saved?.server.replace(/^https?:\/\//, "")}` : "Off"}{#if sync.conflicts.length}<br /><span class="muted small">{sync.conflicts.length} clashing change{sync.conflicts.length > 1 ? "s" : ""} to look at</span>{/if}</span><button class="btn" onclick={() => (app.sheet = "sync")}>{sync.connected ? "Manage…" : "Set up…"}</button></div>
        </div>
        <div class="section-title tiled"><Tile section="about" />About and updates</div>
        <div class="group">
          <div class="row"><span class="label">Version {VERSION}</span><button class="btn" onclick={() => (app.sheet = "about")}>About and updates…</button></div>
        </div>
        <div class="foot"><span style="flex:1"></span><button class="btn primary" onclick={() => (app.sheet = null)}>Done</button></div>
      {:else if app.sheet === "sync"}
        <SyncSettings />
      {:else if app.sheet === "project"}
        <h2 class="tiled"><Tile section="project" size={26} />Project</h2>
        <div class="group">
          <div class="row"><span class="label">Name</span><input class="field" style="width:260px" bind:value={app.name} oninput={() => app.markDirty(true)} /></div>
          <div class="row"><span class="label">Created</span><span class="value">{new Date(app.created).toLocaleString()}</span></div>
          <div class="row"><span class="label">File</span><span class="value">{app.filePath ?? "Not saved to a file"}</span></div>
        </div>
        <div class="section-title">Description</div>
        <textarea class="field" style="width:100%;min-height:110px" bind:value={app.description} oninput={() => app.markDirty(true)} placeholder="Instructions or notes for this lab"></textarea>
        <div class="foot"><span style="flex:1"></span><button class="btn primary" onclick={() => (app.sheet = null)}>Done</button></div>
      {:else if app.sheet === "import" && app.importReport}
        {@const r = app.importReport}
        <h2 class="tiled"><Tile section="import" size={26} />Imported from Packet Tracer</h2>
        <p class="muted">Packet Tracer {r.sourceVersion || "file"} · {r.devices} devices, {r.links} connections, {r.configLines} configuration lines applied.</p>
        {#if !r.skippedDevices.length && !r.skippedLinks.length && !r.unsupportedCommands.length}
          <p class="okline"><Icon name="check" size={15} />Everything in the file was brought over.</p>
        {/if}
        {#if r.skippedDevices.length}
          <div class="section-title">Devices without an equivalent yet ({r.skippedDevices.length})</div>
          <div class="group rlist scroll">{#each r.skippedDevices as d}<div class="row small">{d}</div>{/each}</div>
        {/if}
        {#if r.skippedLinks.length}
          <div class="section-title">Connections not made ({r.skippedLinks.length})</div>
          <div class="group rlist scroll">{#each r.skippedLinks as l}<div class="row small">{l}</div>{/each}</div>
        {/if}
        {#if r.unsupportedCommands.length}
          <div class="section-title">Commands OpenPacketLab doesn't support yet ({r.unsupportedCommands.length})</div>
          <div class="group rlist scroll">{#each r.unsupportedCommands as c}<div class="row small"><span class="muted">{c.device}</span>&nbsp;<code>{c.command}</code></div>{/each}</div>
        {/if}
        {#each r.notes as n}<p class="muted small">{n}</p>{/each}
        <div class="foot"><span class="muted small">Save it to keep it as an OpenPacketLab lab.</span><span style="flex:1"></span><button class="btn primary" onclick={() => (app.sheet = null)}>Done</button></div>
      {:else if app.sheet === "shortcuts"}
        <h2 class="tiled"><Tile section="shortcuts" size={26} />Keyboard shortcuts</h2>
        <div class="group">
          {#each shortcuts as [a, k]}<div class="row"><span class="label">{a}</span><kbd>{k}</kbd></div>{/each}
        </div>
        <div class="foot"><span style="flex:1"></span><button class="btn primary" onclick={() => (app.sheet = null)}>Done</button></div>
      {:else if app.sheet === "image"}
        <ImageExport />
      {:else if app.sheet === "about"}
        <AboutUpdates />
        <div class="foot"><span style="flex:1"></span><button class="btn primary" onclick={() => (app.sheet = null)}>Close</button></div>
      {/if}
    </div>
  </div>
{/if}

{#if app.passwordRequest}
  {@const req = app.passwordRequest}
  <div class="scrim">
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="pw-title">
    <form onsubmit={(e) => { e.preventDefault(); const v = (e.currentTarget.elements.namedItem("pw") as HTMLInputElement).value; app.passwordRequest = null; req.resolve(v); }}>
      <h2 id="pw-title" class="tiled"><Tile section="security" size={26} />Password</h2>
      <p class="muted">{req.message}</p>
      <!-- svelte-ignore a11y_autofocus -->
      <input class="field" style="width:100%" name="pw" type="password" autocomplete="current-password" aria-label="Password" autofocus />
      <div class="foot">
        <span style="flex:1"></span>
        <button type="button" class="btn" onclick={() => { app.passwordRequest = null; req.resolve(null); }}>Cancel</button>
        <button type="submit" class="btn primary">Open</button>
      </div>
    </form>
    </div>
  </div>
{/if}

{#if app.exportRequest}
  {@const req = app.exportRequest}
  <div class="scrim">
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="exp-title">
    <form onsubmit={(e) => { e.preventDefault(); submitExport(req); }}>
      <h2 id="exp-title" class="tiled"><Tile section="security" size={26} />Encrypt the export</h2>
      <p class="muted">Choose a passphrase for {req.what}. Anyone opening the file will need it, and it can't be recovered if you forget it.</p>
      <!-- svelte-ignore a11y_autofocus -->
      <input class="field" style="width:100%" type="password" autocomplete="new-password" aria-label="Passphrase" placeholder="Passphrase" bind:value={expPw} autofocus />
      <StrengthMeter value={expPw} />
      <input class="field" style="width:100%;margin-top:6px" type="password" autocomplete="new-password" aria-label="Passphrase again" placeholder="Passphrase again" bind:value={expPw2} />
      {#if expMsg}<p class="small" style="color:var(--red)">{expMsg}</p>{/if}
      <div class="foot">
        <button type="button" class="btn" onclick={() => { closeExport(); req.resolve({ password: null }); }}>Export unencrypted</button>
        <span style="flex:1"></span>
        <button type="button" class="btn" onclick={() => { closeExport(); req.resolve(null); }}>Cancel</button>
        <button type="submit" class="btn primary">Export encrypted</button>
      </div>
    </form>
    </div>
  </div>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.25);
    display: grid;
    place-items: start center;
    padding-top: 8vh;
    z-index: 1000;
    animation: fade 0.15s;
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  .logo-img {
    display: block;
    margin: 0 auto 6px;
    filter: drop-shadow(0 6px 14px rgba(0, 0, 0, 0.15));
  }
  .nobackups {
    text-align: center;
    padding: 12px;
  }
  .rlist {
    max-height: 160px;
    overflow: auto;
    padding: 0;
  }
  .okline {
    display: flex;
    gap: 6px;
    align-items: center;
    color: var(--green);
  }
  .bhead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 8px;
  }
  .bhead h2 {
    margin: 0;
  }
  .sheet.medium {
    width: min(720px, 96vw);
  }
  .sheet {
    width: min(560px, 94vw);
    max-height: 84vh;
    overflow: auto;
    background: var(--window);
    border-radius: 14px;
    box-shadow: var(--shadow), 0 30px 80px rgba(0, 0, 0, 0.3);
    padding: 20px 22px;
    animation: drop 0.2s ease-out;
  }
  .sheet.wide {
    width: min(980px, 96vw);
    padding: 0;
    overflow: hidden;
  }
  @keyframes drop {
    from {
      transform: translateY(-12px);
      opacity: 0;
    }
  }
  h2 {
    font: 600 18px var(--font-display);
    margin: 0 0 8px;
  }
  .foot {
    display: flex;
    gap: 8px;
    margin-top: 18px;
    align-items: center;
  }
  .small {
    font-size: 11px;
  }
  .welcome {
    display: grid;
    grid-template-columns: 340px 1fr;
    min-height: 520px;
  }
  .hero {
    padding: 36px 30px;
    background: var(--surface);
    border-right: 0.5px solid var(--separator);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }
  h1 {
    font: 700 26px var(--font-display);
    margin: 18px 0 6px;
    letter-spacing: -0.01em;
  }
  .cta {
    display: flex;
    gap: 8px;
    margin: 18px 0;
  }
  .resume,
  .rec {
    all: unset;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    margin-left: -8px;
    border-radius: 6px;
    color: var(--accent);
    font-weight: 500;
  }
  .rec {
    color: var(--label);
    font-weight: 400;
  }
  .rec span {
    font-size: 11px;
  }
  .resume:hover,
  .rec:hover {
    background: var(--fill);
  }
  .recent {
    width: 100%;
  }
  .samples {
    padding: 22px 26px;
    overflow: auto;
    max-height: 84vh;
  }
  .blist {
    max-height: 50vh;
    margin-top: 10px;
  }
  .brow {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 4px;
    border-bottom: 0.5px solid var(--separator);
  }
  .bmain {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .bmain span {
    font-size: 11px;
  }
  :global(html[data-width="compact"]) .welcome,
  :global(html[data-width="medium"]) .welcome {
    grid-template-columns: 1fr;
  }
  /* Phones: dialogs rise from the bottom edge as sheets, full width, clear of
     the notch and the home indicator. */
  :global(html[data-nav="bottom"]) .scrim,
  :global(html[data-height="short"]) .scrim,
  :global(html[data-height="very-short"]) .scrim {
    place-items: end center;
    padding-top: calc(var(--safe-top) + 12px);
  }
  :global(html[data-nav="bottom"]) .sheet,
  :global(html[data-nav="bottom"]) .sheet.medium,
  :global(html[data-nav="bottom"]) .sheet.wide,
  :global(html[data-height="short"]) .sheet,
  :global(html[data-height="short"]) .sheet.medium,
  :global(html[data-height="short"]) .sheet.wide,
  :global(html[data-height="very-short"]) .sheet,
  :global(html[data-height="very-short"]) .sheet.medium,
  :global(html[data-height="very-short"]) .sheet.wide {
    width: 100%;
    max-width: 760px;
    max-height: 100%;
    border-radius: 16px 16px 0 0;
    padding: 20px max(16px, var(--safe-right)) calc(16px + var(--safe-bottom)) max(16px, var(--safe-left));
    animation: rise 0.26s cubic-bezier(0.2, 0.9, 0.3, 1);
  }
  :global(html[data-nav="bottom"]) .sheet.wide,
  :global(html[data-height="short"]) .sheet.wide,
  :global(html[data-height="very-short"]) .sheet.wide {
    padding: 0 0 var(--safe-bottom);
    overflow: auto;
  }
  :global(html[data-nav="bottom"]) .welcome,
  :global(html[data-height="short"]) .welcome,
  :global(html[data-height="very-short"]) .welcome {
    min-height: 0;
  }
  :global(html[data-nav="bottom"]) .hero,
  :global(html[data-height="short"]) .hero,
  :global(html[data-height="very-short"]) .hero {
    padding: 22px 20px 16px;
    border-right: none;
    border-bottom: 0.5px solid var(--separator);
  }
  :global(html[data-nav="bottom"]) .logo-img,
  :global(html[data-height="short"]) .logo-img,
  :global(html[data-height="very-short"]) .logo-img {
    width: 64px;
    height: 64px;
    margin: 0;
  }
  :global(html[data-nav="bottom"]) h1,
  :global(html[data-height="short"]) h1,
  :global(html[data-height="very-short"]) h1 {
    margin-top: 10px;
  }
  :global(html[data-nav="bottom"]) .samples,
  :global(html[data-height="short"]) .samples,
  :global(html[data-height="very-short"]) .samples {
    max-height: none;
    overflow: visible;
    padding: 18px 16px;
  }
  :global(html[data-nav="bottom"]) .foot,
  :global(html[data-height="short"]) .foot,
  :global(html[data-height="very-short"]) .foot {
    flex-wrap: wrap;
  }
  @keyframes rise {
    from {
      transform: translateY(60px);
      opacity: 0.4;
    }
  }
</style>
