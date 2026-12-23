<script lang="ts">
  import { sync } from "../sync/client.svelte";
  import { onMount, untrack } from "svelte";
  import { app } from "./state.svelte";
  import { prefs } from "./prefs.svelte";
  import { backups } from "./storage";
  import { onDesktopOpenFile } from "./platform";
  import { backupManager } from "../backup/manager.svelte";
  import { updater } from "../update/updater.svelte";
  import { logger } from "./log";
  import { startBackground } from "./mobile";
  import { applyAppIcon } from "./appIcon";
  import { actions, deleteSelection, duplicateSelection, saveProject, openProject, openRecent, newProject, selectAll, zoom, zoomToFit } from "./actions";
  import Toolbar from "./components/Toolbar.svelte";
  import Library from "./components/Library.svelte";
  import Canvas from "./components/Canvas.svelte";
  import Inspector from "./components/Inspector.svelte";
  import SimPanel from "./components/SimPanel.svelte";
  import StatusBar from "./components/StatusBar.svelte";
  import DeviceWindow from "./components/DeviceWindow.svelte";
  import Sheets from "./components/Sheets.svelte";
  import Palette from "./components/Palette.svelte";
  import Toasts from "./components/Toasts.svelte";
  import { cheatsheet, closeCheatsheet, openCheatsheet, cheatsheetHas, lessonLinks as cheatLessonLinks } from "../cheatsheet/store.svelte";
  import { crossLinks } from "../learn/links";
  import { LESSONS } from "../learn";
  import Learn from "./components/learn/Learn.svelte";
  import { learn, openLesson } from "../learn/store.svelte";
  import LabGuide from "./components/LabGuide.svelte";
  import { designReport } from "../design/store.svelte";
  import { layout, panelOpen, togglePanel } from "./layout.svelte";
  import MobileBar from "./components/MobileBar.svelte";
  import PanelSlot from "./components/PanelSlot.svelte";

  // Learn section <-> command cheatsheet links.
  crossLinks.openCheatsheet = (id) => openCheatsheet(id);
  crossLinks.cheatsheetHas = cheatsheetHas;
  cheatLessonLinks.open = (id) => openLesson(id);
  cheatLessonLinks.title = (id) => LESSONS.get(id)?.title;

  // Theme -----------------------------------------------------------------
  $effect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = prefs.appearance === "dark" || (prefs.appearance === "system" && mq.matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  });

  $effect(() => {
    backups.limit = prefs.backupCount;
  });

  // Phone layout: a window opening (from the inspector sheet, say) takes over the
  // screen, so the sheet underneath gets out of the way.
  let windowCount = 0;
  $effect(() => {
    const n = app.windows.length;
    if (n > windowCount) layout.panel = null;
    windowCount = n;
  });

  // Moving between layouts keeps what was open. Both side panels (wide windows)
  // and the one panel or sheet (narrower windows) map onto each other, and a
  // panel with the keyboard focus in it (something being typed) stays open.
  let prevPanels = layout.panels;
  $effect(() => {
    const now = layout.panels;
    untrack(() => {
      if (now === prevPanels) return;
      const focused = (document.activeElement?.closest("[data-panel]") as HTMLElement | null)?.dataset.panel as "library" | "inspector" | undefined;
      if (now === "both") {
        if (layout.panel === "library") app.showLibrary = true;
        if (layout.panel === "inspector") app.showInspector = true;
        layout.panel = null;
      } else if (prevPanels === "both") {
        layout.panel = focused ?? (now === "single" && app.showInspector && app.selection.size ? "inspector" : null);
      } else if (now === "sheet") {
        // A side panel becomes a sheet over the canvas only if it is in use.
        layout.panel = focused ?? null;
      }
      prevPanels = now;
    });
  });

  $effect(() => {
    document.title = `${app.dirty ? "• " : ""}${app.name} — OpenPacketLab`;
  });

  onMount(() => {
    applyAppIcon(prefs.appIcon, false).catch(() => undefined);
    let raf = 0;
    const loop = (t: number) => {
      app.frame(t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    // Autosave to local backups.
    const timer = setInterval(() => {
      if (app.dirty && app.net.devices.size) app.backupNow();
    }, Math.max(10, prefs.autosaveSeconds) * 1000);

    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (app.dirty && app.net.devices.size) {
        app.backupNow("Before closing");
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);

    // Scheduled backups to external destinations.
    backupManager.onResult = (d, r) => {
      if (!r.ok) {
        app.toast(`Backup to ${d.name} failed. ${r.message}`, "error");
        // The second failure in a row also gets a system notification, if the user allowed them.
        if (backupManager.state(d.id).failures === 2 && typeof Notification !== "undefined" && Notification.permission === "granted")
          new Notification("OpenPacketLab backup failing", { body: `Backups to ${d.name} failed twice. ${r.message}`.slice(0, 200), tag: `backup-${d.id}` });
      }
      else if (r.trigger === "manual" && r.files) app.toast(`Backed up to ${d.name}`, "success");
    };
    backupManager.start({
      current: () => (app.net.devices.size ? { id: app.projectId, name: app.name, data: JSON.stringify(app.snapshot(), null, 1) } : null),
      all: async () => {
        const seen = new Set<string>();
        const out = [];
        if (app.net.devices.size) {
          seen.add(app.projectId);
          out.push({ id: app.projectId, name: app.name, data: JSON.stringify(app.snapshot(), null, 1) });
        }
        for (const b of await backups.list()) {
          if (seen.has(b.projectId)) continue;
          seen.add(b.projectId);
          const data = await backups.load(b.id);
          if (data) out.push({ id: b.projectId, name: b.name, data });
        }
        return out;
      },
    });

    // Sync with the user's server, when they turned it on.
    sync.start({
      current: () => (app.net.devices.size ? { id: app.projectId, project: app.snapshot() } : null),
      replace: (id, project) => {
        const view = { ...app.view };
        app.restore(project, true);
        app.projectId = id;
        app.view = view;
        app.dirty = false;
      },
      notify: (text) => app.toast(text),
    });

    // In-app updates: migrations after an update, then scheduled checks.
    updater.beforeInstall = async () => {
      if (app.dirty && app.net.devices.size) {
        await app.backupNow("Before updating");
        if (app.filePath) await saveProject(false);
      }
      return true;
    };
    updater.start().then(() => {
      const m = updater.migrated;
      if (m?.rolledBack) app.toast(`The update couldn't convert your data, so it was restored. ${m.rolledBack}`, "error");
      else if (m?.from && m.from !== __APP_VERSION__) app.toast(`Updated to ${__APP_VERSION__}`, "success");
      if (m) logger.info("startup", { from: m.from, migrations: m.ran });
      startBackground(
        async () => {
          await backupManager.tick();
          await sync.syncNow();
          await updater.runDue();
        },
        { minutes: 60, wifiOnly: prefs.mobileWifiOnly, chargingOnly: prefs.mobileChargingOnly },
      );
    });
    window.addEventListener("error", (e) => logger.error("uncaught", { message: e.message }));
    window.addEventListener("unhandledrejection", (e) => logger.error("unhandled rejection", { message: String(e.reason) }));

    let unlistenOpen = () => {};
    onDesktopOpenFile((path) => openRecent(path)).then((u) => (unlistenOpen = u));
    return () => {
      unlistenOpen();
      backupManager.stop();
      cancelAnimationFrame(raf);
      clearInterval(timer);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  });

  function onKey(e: KeyboardEvent) {
    // The Learn view handles its own keys (Esc closes it); keep editor shortcuts away from the canvas behind it.
    if (learn.open) return;
    if (designReport.open) return;
    const target = e.target as HTMLElement;
    const typing = target.closest("input, textarea, select, [contenteditable], .terminal");
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      const map: Record<string, () => void> = {
        s: () => saveProject(e.shiftKey),
        o: () => openProject(),
        n: () => newProject(),
        k: () => (app.palette = !app.palette),
        ",": () => (app.sheet = "prefs"),
      };
      if (k === "e" && e.shiftKey) {
        e.preventDefault();
        app.sheet = "image";
        return;
      }
      if (!typing) {
        Object.assign(map, {
          z: () => (e.shiftKey ? app.redo() : app.undo()),
          y: () => app.redo(),
          d: () => duplicateSelection(),
          a: () => selectAll(),
          "=": () => zoom(1.2),
          "+": () => zoom(1.2),
          "-": () => zoom(1 / 1.2),
          "0": () => zoomToFit(),
        });
      }
      const fn = map[k];
      if (fn) {
        e.preventDefault();
        fn();
      }
      return;
    }
    if (typing) return;
    if (e.key === "Escape") {
      if (cheatsheet.open) closeCheatsheet();
      else if (app.palette) app.palette = false;
      else if (app.sheet) app.sheet = null;
      else {
        app.tool = "select";
        app.pendingConnect = null;
        app.pendingPdu = null;
        app.placing = null;
        app.selection = new Set();
        app.selectedLink = null;
      }
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      deleteSelection();
    } else if (e.key === " " && app.mode === "simulation") {
      e.preventDefault();
      if (e.shiftKey) app.stepBack();
      else app.step();
    } else if (e.key === "v") app.tool = "select";
    else if (e.key === "c") app.tool = "connect";
    else if (e.key === "n") app.tool = "note";
    else if (e.key === "a") app.tool = "area";
    else if (e.key === "p") app.tool = "pdu";
    else if (e.key === "d") app.diagramMode = !app.diagramMode;
    else if (e.key === "Enter" && app.selection.size === 1) app.openWindow([...app.selection][0]);
  }
  void actions;
</script>

<svelte:window onkeydown={onKey} />

<div class="app" class:compact={layout.compact} class:rail={layout.rail}>
  <Toolbar />
  <div class="main">
    {#if layout.rail}<MobileBar rail />{/if}
    <PanelSlot name="library" title="Add a device" side="left" sheet={layout.compact} open={panelOpen("library")} onclose={() => togglePanel("library", false)}><Library /></PanelSlot>
    <div class="center">
      <Canvas />
      <LabGuide />
      {#if app.mode === "simulation"}<SimPanel />{/if}
      <StatusBar />
    </div>
    <PanelSlot name="inspector" title="Details" side="right" sheet={layout.compact} open={panelOpen("inspector")} onclose={() => togglePanel("inspector", false)}><Inspector /></PanelSlot>
  </div>
  {#if layout.compact}<MobileBar />{/if}
  {#each app.windows as w (w.id)}
    <DeviceWindow win={w} />
  {/each}
  <Sheets />
  {#if cheatsheet.open}{#await import("./components/Cheatsheet.svelte") then m}<m.default />{/await}{/if}
  {#if app.palette}<Palette />{/if}
  {#if designReport.open}{#await import("./components/DesignReport.svelte") then m}<m.default />{/await}{/if}
  <Learn />
  <Toasts />
</div>

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  .main {
    flex: 1;
    display: flex;
    min-height: 0;
    position: relative;
  }
  .center {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    position: relative;
  }
</style>
