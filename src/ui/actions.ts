// User-facing commands shared by the toolbar, menus, palette and shortcuts.

import { canvasSize, layout } from "./layout.svelte";
import { openDesignReport } from "../design/store.svelte";
import { app } from "./state.svelte";
import { openCheatsheet } from "../cheatsheet/store.svelte";
import { prefs, savePrefs } from "./prefs.svelte";
import { backupManager } from "../backup/manager.svelte";
import { openProjectFile, openImportFile, saveProjectFile, readPath, isTauri, basename, exportText } from "./platform";
import { backups } from "./storage";
import { importPacketTracer, isPacketTracerFile } from "../interop/packettracer";
import { SAMPLES } from "./samples";
import { runningConfig } from "../engine/cli/show";
import { IosDevice } from "../engine/devices/ios";
import { LIBRARY } from "../engine/project";
import { isArchive, pack, unpack, PasswordNeeded } from "../backup/archive";
import { MODULES } from "../learn";
import { openLesson } from "../learn/store.svelte";

export interface Action {
  id: string;
  title: string;
  group: string;
  shortcut?: string;
  icon?: string;
  run: () => void | Promise<void>;
}

async function confirmDiscard(): Promise<boolean> {
  if (!app.dirty || !app.net.devices.size) return true;
  await app.backupNow("Before closing");
  return true;
}

function remember(name: string, path: string) {
  prefs.recent = [{ name, path, time: Date.now() }, ...prefs.recent.filter((r) => r.path !== path)].slice(0, 10);
  savePrefs();
}

export async function newProject() {
  if (!(await confirmDiscard())) return;
  app.newProject();
  app.sheet = null;
}

/** The lab in a file: a plain .opl, or a compressed or encrypted backup (asks for its password). */
export async function readLabFile(text: string): Promise<unknown | null> {
  if (!isArchive(text)) return JSON.parse(text);
  let password: string | null = null;
  for (;;) {
    try {
      return JSON.parse(await unpack(text, password));
    } catch (e) {
      if (!(e instanceof PasswordNeeded) && !/Wrong pass/.test((e as Error).message)) throw e;
      password = await app.askPassword(password ? "That passphrase didn't work. Try again." : "This file is encrypted. Enter its passphrase (for a backup, the one set for its destination).");
      if (password === null) return null;
    }
  }
}

export async function openProject() {
  if (!(await confirmDiscard())) return;
  try {
    const f = await openProjectFile();
    if (!f) return;
    const data = await readLabFile(f.text);
    if (data === null) return;
    app.restore(data);
    // A backup opens as a new, unsaved lab, so saving doesn't overwrite the backup file.
    app.filePath = isArchive(f.text) ? null : f.path;
    app.dirty = false;
    app.sheet = null;
    if (f.path) remember(app.name, f.path);
    app.toast(`Opened ${f.name}`, "success");
  } catch (e) {
    app.toast(`Could not open the file. ${(e as Error).message}`, "error");
  }
}

export async function openRecent(path: string) {
  try {
    const text = await readPath(path);
    const data = await readLabFile(text);
    if (data === null) return;
    app.restore(data);
    app.filePath = path;
    app.dirty = false;
    app.sheet = null;
    remember(app.name, path);
  } catch (e) {
    app.toast(`Could not open ${basename(path)}. ${(e as Error).message}`, "error");
  }
}

export async function saveProject(saveAs = false) {
  try {
    const text = JSON.stringify(app.snapshot(), null, 1);
    const res = await saveProjectFile(text, app.name.replace(/[\\/:*?"<>|]/g, "-"), app.filePath, saveAs);
    if (res === false) return;
    if (res && isTauri) {
      app.filePath = res;
      remember(app.name, res);
    }
    app.dirty = false;
    await app.backupNow("Saved");
    void backupManager.onSaved();
    app.toast(res ? `Saved ${basename(res)}` : "Project downloaded", "success");
  } catch (e) {
    app.toast(`Could not save. ${(e as Error).message}`, "error");
  }
}

// ------------------------------------------------------------------ import / export

/** Import… : OpenPacketLab labs, lab bundles and Packet Tracer files. */
export async function importFile() {
  try {
    const f = await openImportFile();
    if (f) await importBytes(f.name, f.bytes);
  } catch (e) {
    app.toast(`Could not import. ${(e as Error).message}`, "error");
  }
}

export async function importBytes(name: string, bytes: Uint8Array) {
  try {
    if (isPacketTracerFile(name)) {
      if (!(await confirmDiscard())) return;
      const { project, report } = await importPacketTracer(bytes, name);
      app.restore(project);
      app.filePath = null;
      app.dirty = true;
      app.importReport = report;
      app.sheet = "import";
      await app.backupNow("Imported from Packet Tracer");
      return;
    }
    const data = (await readLabFile(new TextDecoder().decode(bytes))) as { format?: string; labs?: { id?: string; name?: string; project?: unknown }[] } | null;
    if (data === null) return; // an encrypted backup whose password prompt was cancelled
    if (data?.format === "openpacketlab-bundle") {
      let n = 0;
      for (const lab of data.labs ?? []) {
        if (!lab?.project) continue;
        await backups.save(lab.id ?? crypto.randomUUID(), lab.name ?? "Imported lab", JSON.stringify(lab.project), "Imported");
        n++;
      }
      app.sheet = "backups";
      app.toast(`Imported ${n} lab${n === 1 ? "" : "s"}. Pick one to open from the list.`, "success");
      return;
    }
    if (!(await confirmDiscard())) return;
    app.restore(data);
    app.filePath = null;
    app.dirty = true;
    app.sheet = null;
    app.toast(`Imported ${name}`, "success");
  } catch (e) {
    app.toast(`Could not import ${name}. ${(e as Error).message}`, "error");
  }
}

/** Exports a copy of the open lab without changing where it is saved. */
export async function exportLab() {
  const choice = await app.askExportPassphrase("this lab");
  if (!choice) return;
  const text = JSON.stringify(app.snapshot(), null, 1);
  // Encrypted exports use the backup file format, so File > Open reads them like a backup.
  if (choice.password) await exportText(await pack(text, { compress: true, password: choice.password }), `${safeName(app.name)}.oplbackup`, "application/json");
  else await exportText(text, `${safeName(app.name)}.opl`, "application/json");
}

/** Exports every lab in local backups (latest version of each) as one bundle file. */
export async function exportAllLabs() {
  const seen = new Set<string>();
  const labs: { id: string; name: string; saved: string; project: unknown }[] = [];
  if (app.net.devices.size) {
    seen.add(app.projectId);
    labs.push({ id: app.projectId, name: app.name, saved: new Date().toISOString(), project: app.snapshot() });
  }
  for (const b of await backups.list()) {
    if (seen.has(b.projectId)) continue;
    const data = await backups.load(b.id);
    if (!data) continue;
    seen.add(b.projectId);
    labs.push({ id: b.projectId, name: b.name, saved: new Date(b.time).toISOString(), project: JSON.parse(data) });
  }
  if (!labs.length) return app.toast("There are no labs to export yet.");
  const bundle = { format: "openpacketlab-bundle", version: 1, exported: new Date().toISOString(), labs };
  const choice = await app.askExportPassphrase(`all ${labs.length} lab${labs.length === 1 ? "" : "s"}`);
  if (!choice) return;
  const text = choice.password ? await pack(JSON.stringify(bundle), { compress: true, password: choice.password }) : JSON.stringify(bundle);
  await exportText(text, `OpenPacketLab-labs-${new Date().toISOString().slice(0, 10)}.oplbundle`, "application/json");
  app.toast(`Exported ${labs.length} lab${labs.length === 1 ? "" : "s"}${choice.password ? ", encrypted" : ""}`, "success");
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]/g, "-");

export function loadSample(id: string) {
  const s = SAMPLES.find((x) => x.id === id);
  if (!s) return;
  app.restore(s.build());
  // Samples open already converged (links up, spanning tree forwarding, routing learned).
  app.net.advance(40000);
  app.events = [];
  app.dirty = false;
  app.sheet = null;
  // Keep the topology clear of the lab guide panel, and on phones fit it to the small screen.
  if (typeof window !== "undefined" && (s.guide || layout.compact)) {
    const c = canvasSize(!!s.guide);
    zoomToFit(c.width, c.height);
  }
  app.toast(`Loaded “${s.title}”`, "success");
}

export function deleteSelection() {
  if (app.selectedLink) return app.removeLink(app.selectedLink);
  app.removeDevices([...app.selection]);
}

export function duplicateSelection() {
  const devs = app.selectedDevices;
  if (!devs.length) return;
  const ids: string[] = [];
  for (const d of devs) {
    const t = LIBRARY.find((l) => l.kind === d.kind && (!l.variant || l.variant === (d as { variant?: string }).variant)) ?? LIBRARY[0];
    const n = app.addDevice(t, d.x + 40, d.y + 40);
    const cfg = structuredClone(d.serialize()) as Record<string, unknown>;
    // Keep the new device's own name and hardware addresses.
    const hostname = n.hostname;
    stripMacs(cfg);
    n.load(cfg);
    n.hostname = hostname;
    if ((n as IosDevice & { cfg?: { hostname: string } }).cfg) (n as unknown as { cfg: { hostname: string } }).cfg.hostname = hostname;
    if ((n as unknown as { applyConfig?: () => void }).applyConfig) (n as unknown as { applyConfig: () => void }).applyConfig();
    ids.push(n.id);
  }
  app.selection = new Set(ids);
  app.bump();
}

function stripMacs(o: unknown) {
  if (!o || typeof o !== "object") return;
  const r = o as Record<string, unknown>;
  for (const k of Object.keys(r)) {
    if (k === "mac" || k === "macs") delete r[k];
    else if (k === "hostname" && typeof r[k] === "string") delete r[k];
    else stripMacs(r[k]);
  }
}

export function selectAll() {
  app.selection = new Set(app.net.devices.keys());
}

export function exportConfigs() {
  const parts: string[] = [];
  for (const d of app.net.devices.values()) if (d instanceof IosDevice) parts.push(`! ===== ${d.hostname} (${d.model}) =====\n${runningConfig(d)}`);
  if (!parts.length) return app.toast("There are no routers or switches to export.");
  exportText(parts.join("\n\n"), `${app.name}-configs.txt`);
}

export function zoom(delta: number) {
  const z = Math.min(3, Math.max(0.25, app.view.zoom * delta));
  app.view = { ...app.view, zoom: z };
}

export function zoomToFit(width = canvasSize().width, height = canvasSize().height) {
  const ds = [...app.net.devices.values()];
  if (!ds.length) {
    app.view = { x: 0, y: 0, zoom: 1 };
    return;
  }
  const minX = Math.min(...ds.map((d) => d.x)) - 80;
  const maxX = Math.max(...ds.map((d) => d.x)) + 80;
  const minY = Math.min(...ds.map((d) => d.y)) - 80;
  const maxY = Math.max(...ds.map((d) => d.y)) + 100;
  const z = Math.min(1.6, Math.max(0.3, Math.min(width / (maxX - minX), height / (maxY - minY))));
  app.view = { zoom: z, x: -minX * z + (width - (maxX - minX) * z) / 2, y: -minY * z + (height - (maxY - minY) * z) / 2 };
}

/** Lines every device up on the 20 px grid, for tidy diagrams. Undoable. */
export function snapAllToGrid() {
  const ds = [...app.net.devices.values()];
  if (!ds.length) return;
  app.checkpoint();
  for (const d of ds) {
    d.x = Math.round(d.x / 20) * 20;
    d.y = Math.round(d.y / 20) * 20;
  }
  app.markDirty(true);
  app.bump();
  app.toast("Aligned every device to the grid.");
}

export function actions(): Action[] {
  return [
    { id: "new", title: "New Lab", group: "File", shortcut: "N", icon: "doc", run: newProject },
    { id: "open", title: "Open…", group: "File", shortcut: "O", icon: "folder", run: openProject },
    { id: "save", title: "Save", group: "File", shortcut: "S", icon: "save", run: () => saveProject() },
    { id: "saveas", title: "Save As…", group: "File", shortcut: "⇧S", icon: "save", run: () => saveProject(true) },
    { id: "backups", title: "Browse Backups…", group: "File", icon: "history", run: () => void (app.sheet = "backups") },
    { id: "snapshot", title: "Save a Version Now", group: "File", icon: "history", run: async () => {
      await app.backupNow("Manual version");
      app.toast("Version saved to local backups.", "success");
    } },
    { id: "import", title: "Import… (labs, bundles, Packet Tracer .pkt/.pka)", group: "File", icon: "download", run: importFile },
    { id: "export-lab", title: "Export Lab…", group: "File", icon: "upload", run: exportLab },
    { id: "export-all", title: "Export All Labs…", group: "File", icon: "upload", run: exportAllLabs },
    { id: "export-image", title: "Export Image… (PNG up to 4x, SVG)", group: "File", shortcut: "⇧E", icon: "upload", run: () => void (app.sheet = "image") },
    { id: "export-configs", title: "Export All Device Configurations", group: "File", icon: "download", run: exportConfigs },
    { id: "design-report", title: "Design Report (IP Plan, VLANs, Inventory, Cables)", group: "File", icon: "layers", run: openDesignReport },
    { id: "project", title: "Project Info…", group: "File", icon: "info", run: () => void (app.sheet = "project") },
    { id: "welcome", title: "Show Welcome & Sample Labs", group: "File", icon: "sparkle", run: () => void (app.sheet = "welcome") },
    { id: "cheatsheet", title: "Command Cheatsheet (IOS, Windows, Linux, macOS)", group: "Help", icon: "terminal", run: () => openCheatsheet() },
    { id: "undo", title: "Undo", group: "Edit", shortcut: "Z", icon: "undo", run: () => app.undo() },
    { id: "redo", title: "Redo", group: "Edit", shortcut: "⇧Z", icon: "redo", run: () => app.redo() },
    { id: "dup", title: "Duplicate Selection", group: "Edit", shortcut: "D", icon: "duplicate", run: duplicateSelection },
    { id: "delete", title: "Delete Selection", group: "Edit", icon: "trash", run: deleteSelection },
    { id: "selectall", title: "Select All Devices", group: "Edit", shortcut: "A", run: selectAll },
    { id: "tool-select", title: "Select Tool", group: "Tools", icon: "cursor", run: () => void (app.tool = "select") },
    { id: "tool-connect", title: "Connect Tool (Cables)", group: "Tools", icon: "cable", run: () => void (app.tool = "connect") },
    { id: "tool-note", title: "Note Tool", group: "Tools", icon: "note", run: () => void (app.tool = "note") },
    { id: "tool-pdu", title: "Add Simple PDU (Ping)", group: "Tools", icon: "envelope", run: () => void (app.tool = "pdu") },
    { id: "tool-delete", title: "Delete Tool", group: "Tools", icon: "trash", run: () => void (app.tool = "delete") },
    { id: "realtime", title: "Switch to Realtime Mode", group: "Simulation", icon: "clock", run: () => app.setMode("realtime") },
    { id: "simulation", title: "Switch to Simulation Mode", group: "Simulation", icon: "play", run: () => app.setMode("simulation") },
    { id: "step", title: "Step Forward", group: "Simulation", icon: "step", run: () => app.step() },
    { id: "step-back", title: "Step Back", group: "Simulation", icon: "back", run: () => app.stepBack() },
    { id: "restart", title: "Restart Simulation from the Beginning", group: "Simulation", icon: "start", run: () => app.restartSimulation() },
    { id: "ff", title: "Fast Forward Time (30 s)", group: "Simulation", icon: "forward", run: () => app.fastForward() },
    { id: "reset", title: "Clear Simulation (start a new run)", group: "Simulation", icon: "reset", run: () => app.resetSimulation() },
    { id: "zoomin", title: "Zoom In", group: "View", shortcut: "+", icon: "zoomIn", run: () => zoom(1.2) },
    { id: "zoomout", title: "Zoom Out", group: "View", shortcut: "-", icon: "zoomOut", run: () => zoom(1 / 1.2) },
    { id: "fit", title: "Zoom to Fit", group: "View", shortcut: "0", icon: "fit", run: () => zoomToFit() },
    { id: "diagram", title: "Diagram Mode (clean, labelled view)", group: "View", shortcut: "D", icon: "layers", run: () => void (app.diagramMode = !app.diagramMode) },
    { id: "snap-all", title: "Align All Devices to the Grid", group: "View", icon: "fit", run: snapAllToGrid },
    { id: "library", title: "Toggle Device Library", group: "View", icon: "sidebar", run: () => void (app.showLibrary = !app.showLibrary) },
    { id: "inspector", title: "Toggle Inspector", group: "View", icon: "inspector", run: () => void (app.showInspector = !app.showInspector) },
    { id: "prefs", title: "Settings…", group: "App", shortcut: ",", icon: "gear", run: () => void (app.sheet = "prefs") },
    { id: "shortcuts", title: "Keyboard Shortcuts", group: "App", icon: "keyboard", run: () => void (app.sheet = "shortcuts") },
    { id: "about", title: "About and updates", group: "App", icon: "info", run: () => void (app.sheet = "about") },
    { id: "learn", title: "Learn Network+ and CCNA", group: "Learn", icon: "graduation", run: () => openLesson() },
    ...MODULES.flatMap((m) => m.lessons.map((l) => ({ id: `lesson-${l.id}`, title: `Lesson: ${l.title}`, group: "Learn", icon: "book", run: () => openLesson(l.id) }))),
    ...LIBRARY.map((t) => ({ id: `add-${t.kind}-${t.variant ?? ""}`, title: `Add ${t.label}`, group: "Devices", icon: "plus", run: () => void app.addDevice(t, (-app.view.x + 400) / app.view.zoom, (-app.view.y + 300) / app.view.zoom) })),
  ];
}
