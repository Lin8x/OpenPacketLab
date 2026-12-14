// File > Export Image: the lab as a PNG (at 1x to 4x) or SVG.

import { app } from "./state.svelte";
import { prefs, type ImageExportPrefs } from "./prefs.svelte";
import { diagramModel, diagramSvg, PAPER, type DiagramModel, type DiagramPalette, type RenderedSvg } from "./diagram";
import { fitScale, withDpi } from "./png";
import { exportBytes } from "./platform";

/** The editor's own colours, read from the current theme. */
export function themePalette(): DiagramPalette {
  if (typeof document === "undefined") return PAPER;
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  const canvas = v("--canvas", PAPER.background);
  const label = v("--label", PAPER.label);
  return { background: canvas, label, secondary: v("--secondary", PAPER.secondary), wire: label, halo: canvas, pill: v("--fill", PAPER.pill), pillText: label };
}

/** The lab, or only the selected devices and the links between them. */
export function currentModel(selectionOnly = false): DiagramModel {
  const m = diagramModel(app.net, app.notes, app.name);
  if (!selectionOnly || !app.selection.size) return m;
  const ids = app.selection;
  return { ...m, devices: m.devices.filter((d) => ids.has(d.id)), links: m.links.filter((l) => ids.has(l.a.device) && ids.has(l.b.device)), notes: [] };
}

export function renderSvg(s: ImageExportPrefs, selectionOnly = false): RenderedSvg {
  const palette = s.style === "diagram" ? PAPER : themePalette();
  return diagramSvg(currentModel(selectionOnly), {
    style: s.style,
    palette,
    portLabels: s.portLabels,
    addresses: s.addresses,
    notes: s.notes && !selectionOnly,
    legend: s.legend,
    background: s.transparent ? null : palette.background,
  });
}

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Draws the SVG onto a canvas at the given scale and returns PNG bytes. */
export async function rasterize(r: RenderedSvg, scale: number): Promise<Uint8Array> {
  const img = new Image();
  img.decoding = "async";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("The browser could not draw the diagram."));
    img.src = svgDataUrl(r.svg);
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(r.width * scale);
  canvas.height = Math.round(r.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This device could not create an image that large.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("This device could not create an image that large. Try a smaller size.");
  return withDpi(new Uint8Array(await blob.arrayBuffer()), Math.round(96 * scale));
}

function fileBase(): string {
  return (app.name || "lab").replace(/[\\/:*?"<>|]+/g, "-").trim() || "lab";
}

/** Exports with the given settings. Returns false if the user cancelled the save dialog. */
export async function exportImage(s: ImageExportPrefs = prefs.imageExport, selectionOnly = false): Promise<boolean> {
  if (!app.net.devices.size) {
    app.toast("Add some devices before exporting an image.");
    return false;
  }
  const r = renderSvg(s, selectionOnly);
  const suffix = selectionOnly && app.selection.size ? "-selection" : "";
  if (s.format === "svg") {
    const ok = await exportBytes(new TextEncoder().encode(r.svg), `${fileBase()}${suffix}.svg`, "image/svg+xml");
    if (ok) app.toast(`Exported ${r.width} × ${r.height} SVG`, "success");
    return ok;
  }
  const scale = fitScale(r.width, r.height, s.scale);
  const png = await rasterize(r, scale);
  const ok = await exportBytes(png, `${fileBase()}${suffix}${scale > 1 ? `@${Math.round(scale)}x` : ""}.png`, "image/png");
  if (ok) {
    const size = `${Math.round(r.width * scale)} × ${Math.round(r.height * scale)}`;
    app.toast(scale < s.scale ? `Exported ${size} PNG (reduced from ${s.scale}x: this lab is too large for a bigger image on this device)` : `Exported ${size} PNG`, "success");
  }
  return ok;
}
