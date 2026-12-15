<script lang="ts">
  import { app, LIBRARY } from "../state.svelte";
  import { prefs, savePrefs } from "../prefs.svelte";
  import { importBytes, snapAllToGrid, duplicateSelection, zoomToFit } from "../actions";
  import { layout, haptic } from "../layout.svelte";
  import { IosDevice } from "../../engine/devices/ios";
  import { Host } from "../../engine/devices/host";
  import { diagramBody, diagramModel, PAPER, DEFAULT_OPTIONS } from "../diagram";
  import type { Device, Link, Port } from "../../engine/network";
  import DeviceGlyph from "./DeviceGlyph.svelte";
  import Icon from "./Icon.svelte";
  import { AREA_KINDS, areaKind, contains, isArea, nestedNotes, nextAreaName, type AreaKind } from "../../design/areas";

  let svg: SVGSVGElement;
  let w = $state(800);
  let h = $state(600);
  let pointer = $state({ x: 0, y: 0 });
  let marquee = $state<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  let portPicker = $state<{ device: string; x: number; y: number } | null>(null);
  let editingNote = $state<string | null>(null);
  // Areas (sites, racks, zones…): see design/areas.ts.
  let newAreaKind = $state<AreaKind>("site");
  let draftArea = $state<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  let selectedArea = $state<string | null>(null);
  let editingArea = $state<string | null>(null);
  const areas = $derived(app.notes.filter(isArea));

  const devices = $derived((app.tick, [...app.net.devices.values()]));
  const links = $derived((app.tick, [...app.net.links.values()]));
  const now = $derived((app.tick, performance.now()));

  // Diagram mode draws the same picture File > Export Image produces; the
  // elements below then only provide hit areas and selection.
  const diagram = $derived(
    app.diagramMode
      ? (app.tick,
        diagramBody(diagramModel(app.net, [], app.name), {
          ...DEFAULT_OPTIONS,
          palette: PAPER,
          notes: false,
          legend: false,
          background: null,
          portLabels: prefs.diagram.portLabels,
          addresses: prefs.diagram.addresses,
        }))
      : "",
  );

  const PROTO_COLOR: Record<string, string> = {
    ARP: "#ffcc00",
    ICMP: "#ff9500",
    DHCP: "#34c759",
    DNS: "#5ac8fa",
    HTTP: "#007aff",
    HTTPS: "#5856d6",
    TCP: "#8e8e93",
    UDP: "#a2845e",
    Telnet: "#af52de",
    SSH: "#bf5af2",
    RIP: "#ff2d55",
    OSPF: "#ff375f",
    EIGRP: "#ff6482",
    STP: "#30b0c7",
    LLDP: "#64d2ff",
    Syslog: "#8e8e93",
  };

  function toWorld(cx: number, cy: number) {
    const r = svg.getBoundingClientRect();
    return { x: (cx - r.left - app.view.x) / app.view.zoom, y: (cy - r.top - app.view.y) / app.view.zoom };
  }

  function snap(v: number) {
    return prefs.snapToGrid ? Math.round(v / 20) * 20 : v;
  }

  // ------------------------------------------------------------ interactions

  let drag:
    | { kind: "pan"; sx: number; sy: number; vx: number; vy: number }
    | { kind: "move"; ids: string[]; lx: number; ly: number; moved: boolean }
    | { kind: "marquee"; x0: number; y0: number; add: boolean }
    | { kind: "note"; id: string; lx: number; ly: number }
    | { kind: "newArea" }
    | { kind: "area"; id: string; ids: string[]; notes: string[]; lx: number; ly: number; moved: boolean }
    | { kind: "resize"; id: string; moved: boolean }
    | null = null;
  let spaceDown = false;

  // ------------------------------------------------------------ touch
  // One finger pans the canvas, moves devices, notes and areas; two fingers pinch
  // to zoom; a long press opens the same menu as a right-click, or on empty canvas
  // starts a selection box.

  const touches = new Map<number, { x: number; y: number }>();
  let pinch: { d0: number; mx: number; my: number; view: { x: number; y: number; zoom: number } } | null = null;
  let press: { timer: number; x: number; y: number } | null = null;
  let lastPointer = "mouse";

  function startPress(e: PointerEvent, fire: () => void) {
    cancelPress();
    if (e.pointerType === "mouse") return;
    press = {
      x: e.clientX,
      y: e.clientY,
      timer: window.setTimeout(() => {
        press = null;
        haptic();
        fire();
      }, 480),
    };
  }
  function cancelPress() {
    if (press) clearTimeout(press.timer);
    press = null;
  }

  // Runs before the device, note and link handlers, so a second finger can take
  // over whatever the first one started.
  function onPointerDownCapture(e: PointerEvent) {
    lastPointer = e.pointerType;
    if (e.pointerType !== "touch") return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size < 2) return;
    e.stopPropagation();
    if (touches.size > 2) return;
    cancelPress();
    if (drag?.kind === "move" || drag?.kind === "area" || drag?.kind === "resize") onPointerUp();
    drag = null;
    marquee = null;
    draftArea = null;
    const [a, b] = [...touches.values()];
    pinch = { d0: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, view: { ...app.view } };
    svg.setPointerCapture(e.pointerId);
  }

  function pinchMove() {
    if (!pinch || touches.size < 2) return;
    const [a, b] = [...touches.values()];
    const r = svg.getBoundingClientRect();
    const v = pinch.view;
    const z = Math.min(3, Math.max(0.25, (v.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d0));
    // Keep the world point that was under the fingers under the fingers.
    const wx = (pinch.mx - r.left - v.x) / v.zoom;
    const wy = (pinch.my - r.top - v.y) / v.zoom;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    app.view = { zoom: z, x: mx - r.left - wx * z, y: my - r.top - wy * z };
  }

  // Double tap on notes and areas (pointer capture keeps dblclick from arriving).
  let lastTap = { id: "", t: 0 };
  function doubleTap(id: string) {
    const t = performance.now();
    const hit = lastTap.id === id && t - lastTap.t < 400;
    lastTap = hit ? { id: "", t: 0 } : { id, t };
    return hit;
  }

  // ------------------------------------------------------------ context menu

  type MenuTarget = { kind: "device" | "link" | "note" | "area" | "canvas"; id: string; x: number; y: number; wx: number; wy: number };
  let menu = $state<MenuTarget | null>(null);
  // Lifting the finger after a long press can send a click to whatever the menu
  // put under it; ignore clicks that arrive straight after the menu opened.
  let menuAt = 0;
  const justOpened = () => performance.now() - menuAt < 450;

  function openMenu(kind: MenuTarget["kind"], id: string, cx: number, cy: number) {
    const r = svg.getBoundingClientRect();
    const p = toWorld(cx, cy);
    drag = null;
    marquee = null;
    portPicker = null;
    menu = { kind, id, x: cx - r.left, y: cy - r.top, wx: p.x, wy: p.y };
    menuAt = performance.now();
    if (kind === "device" && !app.selection.has(id)) {
      app.selection = new Set([id]);
      app.selectedLink = null;
    }
    if (kind === "link") {
      app.selection = new Set();
      app.selectedLink = id;
    }
  }

  function onContextMenu(e: MouseEvent, kind: MenuTarget["kind"], id: string) {
    e.preventDefault();
    e.stopPropagation();
    // Touch screens open the menu from the long-press timer instead.
    if (lastPointer !== "mouse" || menu) return;
    openMenu(kind, id, e.clientX, e.clientY);
  }

  function showDetails() {
    if (layout.compact) layout.panel = "inspector";
    else app.showInspector = true;
  }

  function addNoteAt(x: number, y: number) {
    app.checkpoint();
    const id = `n${Math.random().toString(36).slice(2, 8)}`;
    app.notes.push({ id, x, y, text: "", color: "yellow" });
    editingNote = id;
    app.tool = "select";
    app.markDirty(true);
  }

  function onPointerDown(e: PointerEvent) {
    if (pinch) return;
    portPicker = null;
    menu = null;
    selectedArea = null;
    const p = toWorld(e.clientX, e.clientY);
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      drag = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: app.view.x, vy: app.view.y };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    if (app.placing) {
      app.addDevice(app.placing, snap(p.x), snap(p.y));
      if (!e.shiftKey) app.placing = null;
      return;
    }
    if (app.tool === "note") {
      addNoteAt(p.x, p.y);
      return;
    }
    if (app.tool === "area") {
      drag = { kind: "newArea" };
      draftArea = { x0: snap(p.x), y0: snap(p.y), x1: snap(p.x), y1: snap(p.y) };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    app.selectedLink = null;
    if (!e.shiftKey) app.selection = new Set();
    if (app.tool === "select" && e.pointerType === "touch") {
      // A finger pans; holding it still first draws a selection box instead.
      drag = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: app.view.x, vy: app.view.y };
      svg.setPointerCapture(e.pointerId);
      startPress(e, () => {
        drag = { kind: "marquee", x0: p.x, y0: p.y, add: false };
        marquee = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
      });
    } else if (app.tool === "select") {
      drag = { kind: "marquee", x0: p.x, y0: p.y, add: e.shiftKey };
      marquee = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
      svg.setPointerCapture(e.pointerId);
    } else {
      drag = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: app.view.x, vy: app.view.y };
      svg.setPointerCapture(e.pointerId);
    }
    app.pendingConnect = null;
  }

  function onPointerMove(e: PointerEvent) {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) return pinchMove();
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) cancelPress();
    const p = toWorld(e.clientX, e.clientY);
    pointer = p;
    if (!drag) return;
    if (drag.kind === "pan") {
      app.view = { ...app.view, x: drag.vx + e.clientX - drag.sx, y: drag.vy + e.clientY - drag.sy };
    } else if (drag.kind === "move") {
      const dx = p.x - drag.lx;
      const dy = p.y - drag.ly;
      if (!drag.moved && Math.hypot(dx, dy) < 2) return;
      if (!drag.moved) app.checkpoint();
      drag.moved = true;
      app.moveDevices(drag.ids, dx, dy);
      drag.lx = p.x;
      drag.ly = p.y;
    } else if (drag.kind === "marquee") {
      marquee = { x0: drag.x0, y0: drag.y0, x1: p.x, y1: p.y };
    } else if (drag.kind === "newArea" && draftArea) {
      draftArea = { ...draftArea, x1: snap(p.x), y1: snap(p.y) };
    } else if (drag.kind === "area") {
      const dx = p.x - drag.lx;
      const dy = p.y - drag.ly;
      if (!drag.moved && Math.hypot(dx, dy) < 2) return;
      if (!drag.moved) app.checkpoint();
      drag.moved = true;
      const ids = new Set([drag.id, ...drag.notes]);
      for (const n of app.notes)
        if (ids.has(n.id)) {
          n.x += dx;
          n.y += dy;
        }
      app.moveDevices(drag.ids, dx, dy);
      drag.lx = p.x;
      drag.ly = p.y;
    } else if (drag.kind === "resize") {
      const a = app.notes.find((x) => x.id === (drag as { id: string }).id);
      if (a) {
        if (!drag.moved) app.checkpoint();
        drag.moved = true;
        a.w = Math.max(80, snap(p.x) - a.x);
        a.h = Math.max(60, snap(p.y) - a.y);
        app.markDirty(true);
      }
    } else if (drag.kind === "note") {
      const n = app.notes.find((x) => x.id === (drag as { id: string }).id);
      if (n) {
        n.x += p.x - drag.lx;
        n.y += p.y - drag.ly;
      }
      drag.lx = p.x;
      drag.ly = p.y;
      app.markDirty(true);
    }
  }

  function onPointerEnd(e: PointerEvent) {
    touches.delete(e.pointerId);
    cancelPress();
    if (pinch) {
      // Lifting one finger of two ends the pinch; the other finger does nothing more.
      if (touches.size < 2) pinch = null;
      drag = null;
      return;
    }
    onPointerUp();
  }

  function onPointerUp() {
    if (drag?.kind === "newArea" && draftArea) {
      const x = Math.min(draftArea.x0, draftArea.x1);
      const y = Math.min(draftArea.y0, draftArea.y1);
      const w = Math.abs(draftArea.x1 - draftArea.x0);
      const h = Math.abs(draftArea.y1 - draftArea.y0);
      if (w >= 40 && h >= 30) {
        app.checkpoint();
        const id = `a${Math.random().toString(36).slice(2, 8)}`;
        app.notes.unshift({ id, x, y, w, h, text: nextAreaName(newAreaKind, app.notes), color: "", shape: "area", area: newAreaKind });
        selectedArea = id;
        editingArea = id;
        app.tool = "select";
        app.markDirty(true);
      }
      draftArea = null;
    }
    if (drag?.kind === "area" && drag.moved && prefs.snapToGrid) {
      for (const id of drag.ids) {
        const d = app.device(id);
        if (d) {
          d.x = snap(d.x);
          d.y = snap(d.y);
        }
      }
      for (const n of app.notes)
        if (n.id === drag.id || drag.notes.includes(n.id)) {
          n.x = snap(n.x);
          n.y = snap(n.y);
        }
      app.bump();
    }
    if ((drag?.kind === "area" || drag?.kind === "resize") && drag.moved) app.markDirty(true);
    if (drag?.kind === "move" && drag.moved && prefs.snapToGrid) {
      for (const id of drag.ids) {
        const d = app.device(id);
        if (d) {
          d.x = snap(d.x);
          d.y = snap(d.y);
        }
      }
      app.bump();
    }
    if (drag?.kind === "marquee" && marquee) {
      const x0 = Math.min(marquee.x0, marquee.x1);
      const x1 = Math.max(marquee.x0, marquee.x1);
      const y0 = Math.min(marquee.y0, marquee.y1);
      const y1 = Math.max(marquee.y0, marquee.y1);
      if (x1 - x0 > 4 || y1 - y0 > 4) {
        const sel = new Set(drag.add ? app.selection : []);
        for (const d of devices) if (d.x >= x0 && d.x <= x1 && d.y >= y0 && d.y <= y1) sel.add(d.id);
        app.selection = sel;
      }
    }
    marquee = null;
    drag = null;
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const r = svg.getBoundingClientRect();
      const cx = e.clientX - r.left;
      const cy = e.clientY - r.top;
      const z0 = app.view.zoom;
      const z = Math.min(3, Math.max(0.25, z0 * Math.exp(-e.deltaY * 0.01)));
      app.view = { zoom: z, x: cx - ((cx - app.view.x) * z) / z0, y: cy - ((cy - app.view.y) * z) / z0 };
    } else {
      app.view = { ...app.view, x: app.view.x - e.deltaX, y: app.view.y - e.deltaY };
    }
  }

  let lastPress = { id: "", t: 0, x: 0, y: 0 };
  function onDevicePointerDown(e: PointerEvent, d: Device) {
    e.stopPropagation();
    if (pinch) return;
    portPicker = null;
    menu = null;
    if (e.button !== 0) return;
    if (spaceDown) return onPointerDown(e);
    if (app.tool === "delete") return app.removeDevices([d.id]);
    if (app.tool === "pdu") {
      if (!app.pendingPdu) {
        app.pendingPdu = d.id;
        if (!layout.coarse) app.toast(`Source: ${d.hostname}. Now click the destination.`);
      } else if (app.pendingPdu !== d.id) {
        app.addPdu(app.pendingPdu, d.id);
        app.pendingPdu = null;
      }
      return;
    }
    if (app.tool === "connect") return connectClick(d, e);
    app.selectedLink = null;
    if (e.shiftKey) {
      const s = new Set(app.selection);
      if (s.has(d.id)) s.delete(d.id);
      else s.add(d.id);
      app.selection = s;
    } else if (!app.selection.has(d.id)) app.selection = new Set([d.id]);
    // Pointer capture retargets dblclick to the svg, so detect double-press here.
    const now = performance.now();
    const isDouble = lastPress.id === d.id && now - lastPress.t < 400 && Math.hypot(e.clientX - lastPress.x, e.clientY - lastPress.y) < 6;
    lastPress = isDouble ? { id: "", t: 0, x: 0, y: 0 } : { id: d.id, t: now, x: e.clientX, y: e.clientY };
    if (isDouble && !e.shiftKey) {
      drag = null;
      app.openWindow(d.id);
      return;
    }
    const p = toWorld(e.clientX, e.clientY);
    drag = { kind: "move", ids: [...app.selection], lx: p.x, ly: p.y, moved: false };
    svg.setPointerCapture(e.pointerId);
    startPress(e, () => openMenu("device", d.id, e.clientX, e.clientY));
  }

  function connectClick(d: Device, e: PointerEvent) {
    const usable = app.usablePorts(d);
    if (!usable.length) return app.toast(`${d.hostname} has no free ports for this cable.`, "error");
    if (app.cable === "auto") {
      if (!app.pendingConnect) {
        app.pendingConnect = { device: d.id, port: "" };
        return;
      }
      const a = app.device(app.pendingConnect.device);
      if (!a || a === d) return;
      const pair = app.pendingConnect.port ? [a.port(app.pendingConnect.port)!, app.autoPortPair(a, d)?.[1]] : app.autoPortPair(a, d);
      if (!pair || !pair[0] || !pair[1]) {
        app.toast(`No compatible free ports between ${a.hostname} and ${d.hostname}.`, "error");
        app.pendingConnect = null;
        return;
      }
      const err = app.connect(pair[0], pair[1] as Port);
      if (err) app.toast(err, "error");
      app.pendingConnect = null;
      return;
    }
    const r = svg.getBoundingClientRect();
    portPicker = { device: d.id, x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function pickPort(p: Port) {
    portPicker = null;
    if (!app.pendingConnect) {
      app.pendingConnect = { device: p.device.id, port: p.name };
      return;
    }
    const a = app.device(app.pendingConnect.device)?.port(app.pendingConnect.port);
    if (!a) return;
    const err = app.connect(a, p);
    if (err) app.toast(err, "error");
    app.pendingConnect = null;
  }

  function onAreaDown(e: PointerEvent, a: (typeof areas)[number]) {
    e.stopPropagation();
    if (pinch) return;
    portPicker = null;
    menu = null;
    if (e.button !== 0) return;
    if (spaceDown) return onPointerDown(e);
    if (app.tool === "delete") {
      app.checkpoint();
      app.notes = app.notes.filter((x) => x.id !== a.id);
      app.markDirty(true);
      return;
    }
    selectedArea = a.id;
    app.selection = new Set();
    app.selectedLink = null;
    const p = toWorld(e.clientX, e.clientY);
    // The area carries the devices, notes and smaller areas inside it.
    const ids = devices.filter((d) => contains(a, d.x, d.y)).map((d) => d.id);
    drag = { kind: "area", id: a.id, ids, notes: nestedNotes(a, app.notes).map((n) => n.id), lx: p.x, ly: p.y, moved: false };
    svg.setPointerCapture(e.pointerId);
    if (e.pointerType !== "mouse" && doubleTap(a.id)) {
      drag = null;
      editingArea = a.id;
      return;
    }
    startPress(e, () => openMenu("area", a.id, e.clientX, e.clientY));
  }

  function onResizeDown(e: PointerEvent, id: string) {
    e.stopPropagation();
    if (pinch) return;
    if (e.button !== 0) return;
    drag = { kind: "resize", id, moved: false };
    svg.setPointerCapture(e.pointerId);
  }

  function removeArea(id: string) {
    app.checkpoint();
    app.notes = app.notes.filter((x) => x.id !== id);
    if (selectedArea === id) selectedArea = null;
    editingArea = null;
    app.markDirty(true);
  }

  const tabWidth = (a: (typeof areas)[number]) => 26 + (AREA_KINDS[areaKind(a)].label.length + a.text.length) * 6.6;

  function onLinkDown(e: PointerEvent, l: Link) {
    e.stopPropagation();
    if (pinch) return;
    menu = null;
    portPicker = null;
    if (app.tool === "delete") return app.removeLink(l.id);
    app.selection = new Set();
    app.selectedLink = l.id;
    if (e.pointerType === "touch") {
      // Cables are thin: a finger that lands on one still pans the canvas.
      drag = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: app.view.x, vy: app.view.y };
      svg.setPointerCapture(e.pointerId);
      startPress(e, () => openMenu("link", l.id, e.clientX, e.clientY));
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      file.arrayBuffer().then((b) => importBytes(file.name, new Uint8Array(b)));
      return;
    }
    const i = e.dataTransfer?.getData("application/x-opl-device");
    if (i === undefined || i === "") return;
    const p = toWorld(e.clientX, e.clientY);
    app.addDevice(LIBRARY[Number(i)], snap(p.x), snap(p.y));
  }

  // ------------------------------------------------------------ geometry

  function ends(l: Link) {
    const a = l.a.device;
    const b = l.b.device;
    // Parallel links between the same two devices are spread apart.
    const siblings = links.filter((x) => (x.a.device === a && x.b.device === b) || (x.a.device === b && x.b.device === a));
    const idx = siblings.indexOf(l);
    const off = (idx - (siblings.length - 1) / 2) * 14;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    return { x1: a.x + nx * off, y1: a.y + ny * off, x2: b.x + nx * off, y2: b.y + ny * off, len, ux: dx / len, uy: dy / len };
  }

  const LIGHT: Record<string, string> = { green: "var(--green)", amber: "var(--orange)", red: "var(--red)", off: "var(--gray)" };

  function cableStyle(l: Link): { color: string; dash?: string; width: number } {
    switch (l.cable) {
      case "crossover":
        return { color: "var(--label)", dash: "7 4", width: 1.8 };
      case "fiber":
        return { color: "#ff9500", width: 2 };
      case "serial":
        return { color: "#ff3b30", width: 2, dash: "12 3 2 3" };
      case "console":
        return { color: "#5ac8fa", width: 1.8, dash: "2 4" };
      case "wireless":
        return { color: "var(--accent)", width: 1.5, dash: "1 5" };
      default:
        return { color: "var(--label)", width: 1.8 };
    }
  }

  function envelopes() {
    void now;
    const out: { x: number; y: number; color: string; proto: string; id: number }[] = [];
    const dur = app.animDuration();
    const t = performance.now();
    for (const a of app.animating) {
      const l = app.net.links.get(a.tx.linkId);
      const from = app.device(a.tx.from);
      const to = app.device(a.tx.to);
      if (!from || !to) continue;
      const k = Math.min(1, (t - a.start) / dur);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      let x1 = from.x,
        y1 = from.y,
        x2 = to.x,
        y2 = to.y;
      if (l) {
        const g = ends(l);
        const forward = l.a.device === from;
        [x1, y1, x2, y2] = forward ? [g.x1, g.y1, g.x2, g.y2] : [g.x2, g.y2, g.x1, g.y1];
      }
      out.push({ x: x1 + (x2 - x1) * e, y: y1 + (y2 - y1) * e, color: a.tx.status === "lost" ? "var(--red)" : PROTO_COLOR[a.tx.proto] ?? "#8e8e93", proto: a.tx.proto, id: a.tx.id });
    }
    if (app.mode === "simulation" && !app.animating.length) {
      // Show frames waiting to be delivered next to their source.
      const pending = [...app.net.inFlight.values()].filter((tx) => app.filters.has(tx.proto));
      const seen = new Map<string, number>();
      for (const tx of pending) {
        const from = app.device(tx.from);
        const to = app.device(tx.to);
        if (!from || !to) continue;
        const key = tx.from + tx.to;
        const n = seen.get(key) ?? 0;
        seen.set(key, n + 1);
        const k = 0.22 + n * 0.06;
        out.push({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, color: PROTO_COLOR[tx.proto] ?? "#8e8e93", proto: tx.proto, id: tx.id });
      }
    }
    return out;
  }

  // Keep animation frames flowing while envelopes move.
  $effect(() => {
    if (!app.animating.length) return;
    let raf = 0;
    const tick = () => {
      app.bump();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  const picker = $derived(portPicker ? app.device(portPicker.device) : undefined);
  const pendingDev = $derived(app.pendingConnect ? app.device(app.pendingConnect.device) : app.pendingPdu ? app.device(app.pendingPdu) : undefined);
  const cursor = $derived(app.placing ? "copy" : app.tool === "connect" || app.tool === "pdu" ? "crosshair" : app.tool === "delete" ? "not-allowed" : app.tool === "note" ? "text" : app.tool === "area" ? "crosshair" : "default");

  const menuDev = $derived(menu?.kind === "device" ? app.device(menu.id) : undefined);
  const menuLink = $derived(menu?.kind === "link" ? app.net.links.get(menu.id) : undefined);

  function connectFrom(d: Device) {
    app.tool = "connect";
    app.pendingPdu = null;
    if (app.cable === "auto") app.pendingConnect = { device: d.id, port: "" };
    else if (menu) portPicker = { device: d.id, x: menu.x, y: menu.y };
  }

  function pingFrom(d: Device) {
    app.tool = "pdu";
    app.pendingConnect = null;
    app.pendingPdu = d.id;
  }

  function cancelTool() {
    app.tool = "select";
    app.placing = null;
    app.pendingConnect = null;
    app.pendingPdu = null;
    portPicker = null;
  }

  // What a tap does next, for touch screens where there is no hover, status
  // line to glance at or Esc key.
  const hint = $derived.by(() => {
    if (app.placing) return { text: `Tap where the ${app.placing.label} should go`, action: "Done" };
    if (app.tool === "connect") return { text: app.pendingConnect ? "Now tap the second device" : "Tap the first device to connect", action: "Cancel" };
    if (app.tool === "pdu") return { text: app.pendingPdu ? "Now tap the device to ping" : "Tap the device that sends the ping", action: "Cancel" };
    if (app.tool === "note") return { text: "Tap where the note should go", action: "Cancel" };
    if (app.tool === "delete") return { text: "Tap a device, cable, note or area to delete it", action: "Done" };
    return null;
  });

  function ipLabel(d: Device): string {
    const any = d as unknown as { active?: { ip: string }; stack?: { interfaces(): { ip?: string; isUp(): boolean }[] } };
    if (any.active) return any.active.ip;
    return "";
  }
</script>

<svelte:window
  onkeydown={(e) => {
    const typing = (e.target as HTMLElement).closest("input,textarea,select,.terminal");
    if (e.key === " " && !typing) spaceDown = true;
    if (!typing && selectedArea && (e.key === "Delete" || e.key === "Backspace")) removeArea(selectedArea);
  }}
  onkeyup={(e) => {
    if (e.key === " ") spaceDown = false;
  }}
/>

<div class="wrap" class:diagram={app.diagramMode} class:compact={layout.compact} class:coarse={layout.coarse} bind:clientWidth={w} bind:clientHeight={h} ondragover={(e) => e.preventDefault()} ondrop={onDrop} role="application" aria-label="Topology canvas">
  <svg bind:this={svg} width={w} height={h} style:cursor onpointerdowncapture={onPointerDownCapture} onpointerdown={onPointerDown} onpointermove={onPointerMove} onpointerup={onPointerEnd} onpointercancel={onPointerEnd} onwheel={onWheel} oncontextmenu={(e) => e.preventDefault()} role="presentation">
    {#if prefs.showGrid}
      <defs>
        <pattern id="grid" width={20 * app.view.zoom} height={20 * app.view.zoom} patternUnits="userSpaceOnUse" x={app.view.x} y={app.view.y}>
          <circle cx="1" cy="1" r={app.view.zoom > 0.6 ? 1 : 0.6} fill="var(--grid)" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#grid)" />
    {/if}
    <g transform="translate({app.view.x} {app.view.y}) scale({app.view.zoom})">
      {#each areas as a (a.id)}
        {@const k = AREA_KINDS[areaKind(a)]}
        {@const sel = selectedArea === a.id}
        <g class="area" class:sel>
          <rect x={a.x} y={a.y} width={a.w} height={a.h} rx="16" fill={k.color} fill-opacity="0.06" stroke={k.color} stroke-opacity={sel ? 0.9 : 0.5} stroke-width={sel ? 2 : 1.5} stroke-dasharray={k.dashed ? "8 6" : undefined} pointer-events="none" />
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <rect class="edge" x={a.x} y={a.y} width={a.w} height={a.h} rx="16" fill="none" stroke="transparent" stroke-width={layout.coarse ? 26 : 12} pointer-events="stroke" onpointerdown={(e) => onAreaDown(e, a)} oncontextmenu={(e) => onContextMenu(e, "area", a.id)} ondblclick={() => (editingArea = a.id)} />
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <g class="tab" transform="translate({a.x + 14} {a.y - 12})" onpointerdown={(e) => onAreaDown(e, a)} oncontextmenu={(e) => onContextMenu(e, "area", a.id)} ondblclick={() => (editingArea = a.id)}>
            <rect width={tabWidth(a)} height="24" rx="12" fill={k.color} />
            <text x="12" y="16"><tspan class="kind">{k.label.toUpperCase()}</tspan><tspan dx="6">{a.text}</tspan></text>
          </g>
          {#if sel}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <rect class="grip" x={a.x + a.w! - 7} y={a.y + a.h! - 7} width="14" height="14" rx="3" fill="var(--elevated)" stroke={k.color} stroke-width="1.5" onpointerdown={(e) => onResizeDown(e, a.id)} />
            {#if layout.coarse}
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <rect class="grip" x={a.x + a.w! - 22} y={a.y + a.h! - 22} width="44" height="44" fill="transparent" onpointerdown={(e) => onResizeDown(e, a.id)} />
            {/if}
          {/if}
          {#if editingArea === a.id}
            <foreignObject x={a.x + 14} y={a.y + 18} width="250" height="150">
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <form class="areaedit" onpointerdown={(e) => e.stopPropagation()} onsubmit={(e) => { e.preventDefault(); editingArea = null; app.markDirty(true); }}>
                <!-- svelte-ignore a11y_autofocus -->
                <input aria-label="Area name" bind:value={a.text} autofocus onfocus={(e) => (e.currentTarget as HTMLInputElement).select()} />
                <select aria-label="Area type" bind:value={a.area} onchange={() => app.markDirty(true)}>
                  {#each Object.entries(AREA_KINDS) as [id, v]}<option value={id}>{v.label}</option>{/each}
                </select>
                <p>{k.hint}</p>
                <div class="row">
                  <button type="button" class="btn plain" onclick={() => removeArea(a.id)}>Delete</button>
                  <button type="submit" class="btn primary">Done</button>
                </div>
              </form>
            </foreignObject>
          {/if}
        </g>
      {/each}
      {#if draftArea}
        {@const k = AREA_KINDS[newAreaKind]}
        <rect x={Math.min(draftArea.x0, draftArea.x1)} y={Math.min(draftArea.y0, draftArea.y1)} width={Math.abs(draftArea.x1 - draftArea.x0)} height={Math.abs(draftArea.y1 - draftArea.y0)} rx="16" fill={k.color} fill-opacity="0.08" stroke={k.color} stroke-width="1.5" stroke-dasharray="6 4" pointer-events="none" />
      {/if}

      {#each app.diagramMode && !prefs.diagram.notes ? [] : app.notes.filter((n) => n.shape !== "area") as n (n.id)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <g
          class="note"
          transform="translate({n.x} {n.y})"
          onpointerdown={(e) => {
            e.stopPropagation();
            if (pinch) return;
            menu = null;
            if (app.tool === "delete") {
              app.checkpoint();
              app.notes = app.notes.filter((x) => x.id !== n.id);
              return;
            }
            if (e.pointerType !== "mouse" && doubleTap(n.id)) {
              editingNote = n.id;
              return;
            }
            const p = toWorld(e.clientX, e.clientY);
            drag = { kind: "note", id: n.id, lx: p.x, ly: p.y };
            svg.setPointerCapture(e.pointerId);
            startPress(e, () => openMenu("note", n.id, e.clientX, e.clientY));
          }}
          oncontextmenu={(e) => onContextMenu(e, "note", n.id)}
          ondblclick={() => (editingNote = n.id)}
        >
          <foreignObject width={n.w ?? 220} height={n.h ?? 110}>
            {#if editingNote === n.id}
              <!-- svelte-ignore a11y_autofocus -->
              <textarea class="notetext {n.color}" bind:value={n.text} autofocus onblur={() => { editingNote = null; if (!n.text.trim()) app.notes = app.notes.filter((x) => x.id !== n.id); app.markDirty(true); }} onpointerdown={(e) => e.stopPropagation()}></textarea>
            {:else}
              <div class="notetext {n.color}">{n.text || (layout.coarse ? "Double-tap to edit" : "Double-click to edit")}</div>
            {/if}
          </foreignObject>
        </g>
      {/each}

      {#if app.diagramMode}{@html diagram}{/if}

      {#each links as l (l.id)}
        {@const g = ends(l)}
        {@const st = cableStyle(l)}
        {@const sel = app.selectedLink === l.id}
        <g class="link" onpointerdown={(e) => onLinkDown(e, l)} oncontextmenu={(e) => onContextMenu(e, "link", l.id)} role="presentation">
          <line x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} stroke="transparent" stroke-width={layout.coarse ? 24 : 14} />
          {#if sel}<line x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} stroke="var(--accent)" stroke-width={st.width + 5} stroke-opacity="0.35" stroke-linecap="round" />{/if}
          {#if !app.diagramMode}<line x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} stroke={st.color} stroke-width={st.width} stroke-dasharray={st.dash} stroke-opacity="0.75" stroke-linecap="round" />{/if}
          {#if prefs.showLinkLights && g.len > 70 && !app.diagramMode}
            <circle cx={g.x1 + g.ux * 34} cy={g.y1 + g.uy * 34} r="4.2" fill={LIGHT[l.a.light]} stroke="var(--canvas)" stroke-width="1.5" />
            <circle cx={g.x2 - g.ux * 34} cy={g.y2 - g.uy * 34} r="4.2" fill={LIGHT[l.b.light]} stroke="var(--canvas)" stroke-width="1.5" />
          {/if}
          {#if prefs.showPortLabels && g.len > 120 && !app.diagramMode}
            <text class="plabel" x={g.x1 + g.ux * 52 + (g.uy > 0 ? 6 : -6) * Math.abs(g.ux)} y={g.y1 + g.uy * 52 + 3} text-anchor="middle">{l.a.short}</text>
            <text class="plabel" x={g.x2 - g.ux * 52 + (g.uy > 0 ? 6 : -6) * Math.abs(g.ux)} y={g.y2 - g.uy * 52 + 3} text-anchor="middle">{l.b.short}</text>
          {/if}
        </g>
      {/each}

      {#if pendingDev}
        <line class="rubber" x1={pendingDev.x} y1={pendingDev.y} x2={pointer.x} y2={pointer.y} />
      {/if}

      {#each devices as d (d.id)}
        {@const sel = app.selection.has(d.id)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <g class="device" transform="translate({(app.tick, d.x)} {d.y})" onpointerdown={(e) => onDevicePointerDown(e, d)} oncontextmenu={(e) => onContextMenu(e, "device", d.id)}>
          {#if sel}<rect x="-34" y="-34" width="68" height="68" rx="16" class="selring" />{/if}
          {#if app.pendingConnect?.device === d.id || app.pendingPdu === d.id}<rect x="-34" y="-34" width="68" height="68" rx="16" class="pendring" />{/if}
          {#if app.diagramMode}
            <rect x="-30" y="-32" width="60" height="62" fill="transparent" />
          {:else}
            <DeviceGlyph kind={d.kind} size={50} x={-25} y={-28} dim={!d.powered} />
            <text class="dlabel" y="40" text-anchor="middle">{d.hostname}</text>
            {#if ipLabel(d) && app.view.zoom > 0.7}<text class="dsub" y="53" text-anchor="middle">{ipLabel(d)}</text>{/if}
          {/if}
          {#if !d.powered && !app.diagramMode}<g transform="translate(18 -30)"><circle r="8" fill="var(--red)" /><path d="M0 -4v3.5M-2.8 -2.2a4 4 0 1 0 5.6 0" stroke="#fff" stroke-width="1.5" fill="none" stroke-linecap="round" /></g>{/if}
        </g>
      {/each}

      {#each app.diagramMode ? [] : envelopes() as env (env.id)}
        <g transform="translate({env.x - 11} {env.y - 8})" class="env">
          <rect width="22" height="16" rx="3" fill={env.color} stroke="rgba(0,0,0,.25)" stroke-width="0.6" />
          <path d="M1.5 2l9.5 7 9.5-7" stroke="rgba(255,255,255,.9)" stroke-width="1.4" fill="none" />
        </g>
      {/each}

      {#if marquee}
        <rect class="marquee" x={Math.min(marquee.x0, marquee.x1)} y={Math.min(marquee.y0, marquee.y1)} width={Math.abs(marquee.x1 - marquee.x0)} height={Math.abs(marquee.y1 - marquee.y0)} />
      {/if}
    </g>
  </svg>
  {#if app.tool === "area"}
    <div class="areapick" role="toolbar" aria-label="Area type">
      <span class="muted">Drag to draw a</span>
      {#each Object.entries(AREA_KINDS) as [id, v]}
        <button class:on={newAreaKind === id} title={v.hint} onclick={() => (newAreaKind = id as AreaKind)}><i style:background={v.color}></i>{v.label}</button>
      {/each}
      {#if layout.coarse}<button class="done" onclick={cancelTool}>Done</button>{/if}
    </div>
  {/if}

  {#if !devices.length && !app.sheet}
    <div class="empty">
      <div class="emptycard">
        <Icon name="network" size={34} stroke={1.4} />
        <h2>Start building</h2>
        {#if layout.compact}
          <p class="muted">Tap <b>Add</b> to place a router, switch or PC, then use <b>Connect</b> to cable them together. Pinch to zoom, drag to move around.</p>
        {:else}
          <p class="muted">Drag a router, switch or PC from the library, then use the Connect tool to cable them together.</p>
        {/if}
        <button class="btn" onclick={() => (app.sheet = "welcome")}>Open a sample lab</button>
      </div>
    </div>
  {/if}

  {#if picker && portPicker}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    {#if layout.compact}<div class="ctxscrim" onclick={() => (portPicker = null)}></div>{/if}
    <div class="picker" style="left:{Math.min(portPicker.x + 8, w - 240)}px; top:{Math.min(portPicker.y + 8, h - 300)}px" role="menu">
      <div class="phead">{picker.hostname}: choose a port</div>
      <div class="scroll plist">
        {#each picker.ports as p}
          {@const usable = !p.link && app.usablePorts(picker).includes(p)}
          <button role="menuitem" disabled={!usable} onclick={() => pickPort(p)}>
            <span class="dot" style="background:{p.link ? 'var(--gray)' : 'var(--green)'}"></span>
            <span class="pn">{p.name}</span>
            <span class="muted pm">{p.link ? "in use" : p.media}</span>
          </button>
        {/each}
      </div>
    </div>
  {/if}

  {#if menu}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="ctxscrim" onclick={() => !justOpened() && (menu = null)} oncontextmenu={(e) => { e.preventDefault(); if (lastPointer === "mouse") menu = null; }}></div>
    <div class="ctx" role="menu" onclickcapture={(e) => justOpened() && e.stopPropagation()} style="left:{Math.max(8, Math.min(menu.x, w - 230))}px; top:{Math.max(8, Math.min(menu.y, h - 300))}px">
      {#if menuDev}
        {@const many = app.selection.has(menuDev.id) && app.selection.size > 1}
        <div class="chead"><DeviceGlyph kind={menuDev.kind} size={22} /><span>{many ? `${app.selection.size} devices` : menuDev.hostname}</span></div>
        {#if !many}
          <button role="menuitem" onclick={() => { const id = menuDev.id; menu = null; app.openWindow(id); }}><Icon name={menuDev instanceof IosDevice ? "terminal" : "eye"} size={16} />{menuDev instanceof IosDevice ? "Open CLI" : menuDev instanceof Host ? "Open Desktop" : "Open"}</button>
          <button role="menuitem" onclick={() => { menu = null; showDetails(); }}><Icon name="info" size={16} />Details</button>
          <button role="menuitem" onclick={() => { connectFrom(menuDev); menu = null; }}><Icon name="cable" size={16} />Connect a cable</button>
          <button role="menuitem" onclick={() => { pingFrom(menuDev); menu = null; }}><Icon name="envelope" size={16} />Ping from here</button>
          <button role="menuitem" onclick={() => { menuDev.setPower(!menuDev.powered); app.markDirty(); app.bump(); menu = null; }}><Icon name="power" size={16} />{menuDev.powered ? "Turn off" : "Turn on"}</button>
        {/if}
        <button role="menuitem" onclick={() => { menu = null; duplicateSelection(); }}><Icon name="duplicate" size={16} />Duplicate</button>
        <button role="menuitem" class="danger" onclick={() => { const ids = many ? [...app.selection] : [menuDev.id]; menu = null; app.removeDevices(ids); }}><Icon name="trash" size={16} />Delete</button>
      {:else if menuLink}
        <div class="chead"><Icon name="cable" size={18} /><span>{menuLink.a.device.hostname} {menuLink.a.short} – {menuLink.b.device.hostname} {menuLink.b.short}</span></div>
        <button role="menuitem" onclick={() => { menu = null; showDetails(); }}><Icon name="info" size={16} />Details</button>
        <button role="menuitem" class="danger" onclick={() => { const id = menuLink.id; menu = null; app.removeLink(id); }}><Icon name="trash" size={16} />Delete cable</button>
      {:else if menu.kind === "note"}
        {@const id = menu.id}
        <div class="chead"><Icon name="note" size={18} /><span>Note</span></div>
        <button role="menuitem" onclick={() => { menu = null; editingNote = id; }}><Icon name="note" size={16} />Edit text</button>
        <button role="menuitem" class="danger" onclick={() => { menu = null; app.checkpoint(); app.notes = app.notes.filter((x) => x.id !== id); app.markDirty(true); }}><Icon name="trash" size={16} />Delete note</button>
      {:else if menu.kind === "area"}
        {@const id = menu.id}
        <div class="chead"><Icon name="layers" size={18} /><span>{app.notes.find((x) => x.id === id)?.text ?? "Area"}</span></div>
        <button role="menuitem" onclick={() => { menu = null; editingArea = id; }}><Icon name="note" size={16} />Rename or change type</button>
        <button role="menuitem" class="danger" onclick={() => { menu = null; removeArea(id); }}><Icon name="trash" size={16} />Delete area</button>
      {/if}
      {#if layout.compact}<button role="menuitem" class="cancel" onclick={() => (menu = null)}>Cancel</button>{/if}
    </div>
  {/if}

  {#if hint && layout.coarse && app.tool !== "area"}
    <div class="hintpill" role="status">
      <span>{hint.text}</span>
      <button onclick={cancelTool}>{hint.action}</button>
    </div>
  {/if}

  {#if app.diagramMode}
    <div class="diagbar" role="toolbar" aria-label="Diagram mode">
      <span class="dtitle">Diagram</span>
      <label><input type="checkbox" bind:checked={prefs.diagram.portLabels} onchange={savePrefs} />Interfaces</label>
      <label><input type="checkbox" bind:checked={prefs.diagram.addresses} onchange={savePrefs} />Addresses</label>
      <label><input type="checkbox" bind:checked={prefs.diagram.notes} onchange={savePrefs} />Notes</label>
      <span class="sep"></span>
      <button class="btn plain" onclick={snapAllToGrid} title="Line every device up on the grid">Align to grid</button>
      <button class="btn plain" onclick={() => (app.sheet = "image")}><Icon name="upload" size={14} />Export Image…</button>
      <button class="btn plain icon" aria-label="Leave diagram mode" title="Leave diagram mode (D)" onclick={() => (app.diagramMode = false)}><Icon name="close" size={14} /></button>
    </div>
  {/if}

  <div class="zoombar">
    {#if layout.coarse}<button class="btn plain icon" aria-label="Zoom to fit" title="Zoom to fit" onclick={() => zoomToFit(w - 40, h - 40)}><Icon name="fit" size={15} /></button>{/if}
    <button class="btn plain icon" aria-label="Zoom out" onclick={() => (app.view = { ...app.view, zoom: Math.max(0.25, app.view.zoom / 1.2) })}><Icon name="minus" size={15} /></button>
    <button class="btn plain zl" onclick={() => (app.view = { ...app.view, zoom: 1 })} title="Actual size">{Math.round(app.view.zoom * 100)}%</button>
    <button class="btn plain icon" aria-label="Zoom in" onclick={() => (app.view = { ...app.view, zoom: Math.min(3, app.view.zoom * 1.2) })}><Icon name="plus" size={15} /></button>
  </div>
</div>

<style>
  .wrap {
    flex: 1;
    position: relative;
    overflow: hidden;
    background: var(--canvas);
    min-height: 0;
  }
  svg {
    display: block;
    touch-action: none;
  }
  .device {
    cursor: inherit;
  }
  .dlabel {
    font-size: 12px;
    font-weight: 600;
    fill: var(--label);
    paint-order: stroke;
    stroke: var(--canvas);
    stroke-width: 4px;
    stroke-linejoin: round;
  }
  .dsub {
    font-size: 10.5px;
    fill: var(--secondary);
    font-variant-numeric: tabular-nums;
    paint-order: stroke;
    stroke: var(--canvas);
    stroke-width: 4px;
  }
  .plabel {
    font-size: 9.5px;
    fill: var(--secondary);
    paint-order: stroke;
    stroke: var(--canvas);
    stroke-width: 3px;
  }
  .selring {
    fill: var(--accent-soft);
    stroke: var(--accent);
    stroke-width: 1.5;
  }
  .pendring {
    fill: none;
    stroke: var(--green);
    stroke-width: 2;
    stroke-dasharray: 4 3;
  }
  .rubber {
    stroke: var(--accent);
    stroke-width: 1.5;
    stroke-dasharray: 5 4;
    pointer-events: none;
  }
  .marquee {
    fill: var(--accent-soft);
    stroke: var(--accent);
    stroke-width: 1;
  }
  .env {
    pointer-events: none;
    filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.3));
  }
  .area .tab {
    cursor: move;
  }
  .area .edge {
    cursor: move;
  }
  .area .grip {
    cursor: nwse-resize;
  }
  .area text {
    font: 600 12px var(--font);
    fill: #fff;
    user-select: none;
  }
  .area .kind {
    font-size: 9.5px;
    letter-spacing: 0.06em;
    fill-opacity: 0.8;
  }
  .areaedit {
    background: var(--elevated);
    box-shadow: var(--shadow);
    border-radius: 10px;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font: 12px var(--font);
    color: var(--label);
  }
  .areaedit p {
    margin: 0;
    color: var(--secondary);
    font-size: 11px;
  }
  .areaedit .row {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }
  .areapick {
    position: absolute;
    top: 10px;
    left: 10px;
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
    max-width: min(560px, calc(100% - 360px));
    min-width: 220px;
    padding: 5px 8px;
    border-radius: 10px;
    background: var(--elevated);
    box-shadow: var(--shadow);
    font-size: 12px;
  }
  .areapick button {
    all: unset;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: 7px;
    cursor: pointer;
  }
  .areapick button.on {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .areapick i {
    width: 9px;
    height: 9px;
    border-radius: 3px;
  }
  .notetext {
    width: 100%;
    height: 100%;
    padding: 8px 10px;
    border-radius: 8px;
    font: 12px/1.4 var(--font);
    color: #1d1d1f;
    background: #fff6b3;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
    border: none;
    resize: none;
    outline: none;
    overflow: hidden;
    white-space: pre-wrap;
    user-select: text;
  }
  .notetext.blue {
    background: #d7ebff;
  }
  .notetext.green {
    background: #d9f5df;
  }
  .notetext.pink {
    background: #ffe0ea;
  }
  .empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
  }
  .emptycard {
    text-align: center;
    max-width: 320px;
    color: var(--secondary);
    pointer-events: auto;
  }
  .emptycard h2 {
    color: var(--label);
    font: 600 20px var(--font-display);
    margin: 10px 0 6px;
  }
  .picker {
    position: absolute;
    width: 230px;
    background: var(--elevated);
    border-radius: 10px;
    box-shadow: var(--shadow);
    padding: 4px;
    z-index: 5;
  }
  .phead {
    font-size: 11px;
    font-weight: 600;
    color: var(--secondary);
    padding: 6px 8px 4px;
  }
  .plist {
    max-height: 260px;
  }
  .picker button {
    all: unset;
    display: flex;
    align-items: center;
    gap: 8px;
    width: calc(100% - 16px);
    padding: 4px 8px;
    border-radius: 5px;
  }
  @media (hover: hover) {
    .picker button:not(:disabled):hover {
      background: var(--accent);
      color: #fff;
    }
  }
  .picker button:disabled {
    opacity: 0.4;
  }
  .pn {
    flex: 1;
  }
  .pm {
    font-size: 11px;
  }
  /* Diagram mode: white paper whatever the theme. */
  .wrap.diagram {
    --canvas: #ffffff;
    --grid: rgba(60, 60, 67, 0.14);
    --label: #1d1d1f;
    --secondary: #5b5f67;
    --elevated: #ffffff;
    --surface: rgba(255, 255, 255, 0.9);
    --separator: rgba(60, 60, 67, 0.2);
    --fill: rgba(120, 120, 128, 0.12);
    color: #1d1d1f;
    color-scheme: light;
  }
  .diagbar {
    position: absolute;
    left: 50%;
    top: 12px;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 6px 4px 12px;
    background: var(--elevated);
    color: var(--label);
    border-radius: 10px;
    box-shadow: var(--shadow-sm);
    font-size: 12px;
    white-space: nowrap;
    max-width: calc(100% - 24px);
    overflow-x: auto;
    z-index: 4;
  }
  .compact .diagbar {
    left: var(--edge-l);
    right: var(--edge-r);
    transform: none;
    flex-wrap: wrap;
    row-gap: 2px;
    white-space: normal;
    justify-content: center;
  }
  .compact .diagbar .sep {
    display: none;
  }
  .diagbar .dtitle {
    font-weight: 600;
  }
  .diagbar label {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .diagbar .sep {
    width: 0.5px;
    align-self: stretch;
    background: var(--separator);
  }
  .diagbar .btn {
    font-size: 12px;
    gap: 4px;
  }
  .ctxscrim {
    position: absolute;
    inset: 0;
    z-index: 6;
  }
  .ctx {
    position: absolute;
    z-index: 7;
    width: 220px;
    padding: 5px;
    border-radius: 10px;
    background: var(--elevated);
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    animation: pop 0.12s ease-out;
  }
  .chead {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 9px 7px;
    font-weight: 600;
    border-bottom: 0.5px solid var(--separator);
    margin-bottom: 3px;
    min-width: 0;
  }
  .chead span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ctx button {
    all: unset;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 10px;
    border-radius: 6px;
  }
  .ctx button.danger {
    color: var(--red);
  }
  @media (hover: hover) {
    .ctx button:hover {
      background: var(--accent);
      color: #fff;
    }
  }
  .ctx button:active {
    background: var(--fill);
  }
  @keyframes pop {
    from {
      transform: scale(0.96);
      opacity: 0;
    }
  }
  .hintpill {
    position: absolute;
    top: 10px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: calc(100% - 20px - var(--safe-left) - var(--safe-right));
    padding: 5px 5px 5px 14px;
    border-radius: 999px;
    background: var(--label);
    color: var(--window);
    box-shadow: var(--shadow);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
  }
  .hintpill span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .hintpill button {
    all: unset;
    flex: none;
    padding: 7px 14px;
    border-radius: 999px;
    background: var(--accent);
    color: #fff;
    font-weight: 600;
  }
  /* Touch screens: bigger rows in menus and pickers. */
  .coarse .ctx button,
  .coarse .picker button {
    padding: 11px 12px;
  }
  .coarse .areapick button {
    padding: 8px 10px;
  }
  .areapick .done {
    background: var(--accent);
    color: #fff;
    font-weight: 600;
    margin-left: auto;
  }
  /* Phones: menus and the port picker are action sheets along the bottom. */
  .compact .ctxscrim {
    background: rgba(0, 0, 0, 0.25);
  }
  /* Landscape phones: keep overlays clear of the notch and rounded corners. */
  .wrap.compact {
    --edge-l: max(8px, var(--safe-left));
    --edge-r: max(8px, var(--safe-right));
  }
  .compact .zoombar {
    right: max(12px, var(--safe-right));
  }
  .compact .ctx,
  .compact .picker {
    position: absolute;
    left: var(--edge-l) !important;
    right: var(--edge-r);
    top: auto !important;
    bottom: 8px;
    width: auto;
    max-height: calc(100% - 16px);
    overflow: auto;
    border-radius: 14px;
    font-size: 15px;
    animation: rise 0.22s cubic-bezier(0.2, 0.9, 0.3, 1);
    z-index: 7;
  }
  .compact .plist {
    max-height: 50vh;
  }
  .compact .ctx .cancel {
    justify-content: center;
    font-weight: 600;
    color: var(--accent);
    border-top: 0.5px solid var(--separator);
    border-radius: 0 0 9px 9px;
    margin-top: 3px;
  }
  .compact .areapick {
    left: var(--edge-l);
    right: var(--edge-r);
    max-width: none;
    min-width: 0;
  }
  @keyframes rise {
    from {
      transform: translateY(40px);
      opacity: 0;
    }
  }
  .zoombar {
    position: absolute;
    right: 12px;
    bottom: 12px;
    display: flex;
    align-items: center;
    background: var(--surface);
    backdrop-filter: blur(20px);
    -webkit-backdrop-filter: blur(20px);
    border-radius: 9px;
    box-shadow: var(--shadow-sm);
    padding: 2px;
  }
  .zl {
    width: 52px;
    padding: 0;
    font-variant-numeric: tabular-nums;
  }
</style>
