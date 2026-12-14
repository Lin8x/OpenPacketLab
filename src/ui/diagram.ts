// Draws a lab as a standalone SVG: used by diagram mode on the canvas and by
// File > Export Image. Pure functions of a plain model, so it can be tested
// and rendered off screen at any size.

import { maskToPrefix, networkOf, isValidIp, isValidMask } from "../engine/addr";
import { CABLE_LABEL, type CableType, type Device, type DeviceKind, type Network } from "../engine/network";
import type { NoteRecord } from "../engine/project";
import { shortIfName } from "../engine/devices/router";
import { GLYPH, KIND_COLOR } from "./glyphs";
import { AREA_KINDS, areaKind } from "../design/areas";

// ------------------------------------------------------------------ model

export interface DiagramAddr {
  ip: string;
  prefix: number;
  network: string;
}

export interface DiagramDevice {
  id: string;
  kind: DeviceKind;
  hostname: string;
  model: string;
  x: number;
  y: number;
  powered: boolean;
  /** Host address shown under the name (PCs, servers, ...). */
  address?: DiagramAddr;
  /** Logical interfaces that have no cable of their own: SVIs, loopbacks, subinterfaces. */
  logical: { name: string; addr: DiagramAddr }[];
}

export interface DiagramEnd {
  device: string;
  port: string;
  addr?: DiagramAddr;
}

export interface DiagramLink {
  id: string;
  cable: CableType;
  up: boolean;
  a: DiagramEnd;
  b: DiagramEnd;
}

export interface DiagramModel {
  name: string;
  devices: DiagramDevice[];
  links: DiagramLink[];
  notes: NoteRecord[];
}

function addr(ip: string | undefined, mask: string | undefined): DiagramAddr | undefined {
  if (!ip || !mask || !isValidIp(ip) || !isValidMask(mask) || ip === "0.0.0.0") return undefined;
  return { ip, prefix: maskToPrefix(mask), network: networkOf(ip, mask) };
}

/** Short interface names, as the CLI and the canvas write them: GigabitEthernet0/0.10 -> Gi0/0.10. */
export const shortIf = shortIfName;

/** Reads what a diagram needs out of the live network. */
export function diagramModel(net: Network, notes: NoteRecord[], name: string): DiagramModel {
  const devices: DiagramDevice[] = [];
  const portAddr = new Map<string, DiagramAddr>();
  for (const d of net.devices.values()) {
    const dev: DiagramDevice = { id: d.id, kind: d.kind, hostname: d.hostname, model: d.model, x: d.x, y: d.y, powered: d.powered, logical: [] };
    const any = d as Device & { active?: { ip: string; mask: string }; isHost: boolean; stack?: { interfaces(): { name: string; ip?: string; mask?: string }[] } };
    if (any.isHost && any.active) {
      dev.address = addr(any.active.ip, any.active.mask);
      // The NIC carries the host address too, so a host-to-router link gets its subnet label.
      const nic = d.ports.find((p) => p.media !== "console");
      if (dev.address && nic) portAddr.set(`${d.id}/${nic.name}`, dev.address);
    } else if (any.stack) {
      const portNames = new Set(d.ports.map((p) => p.name));
      for (const i of any.stack.interfaces()) {
        const a = addr(i.ip, i.mask);
        if (!a) continue;
        if (portNames.has(i.name)) portAddr.set(`${d.id}/${i.name}`, a);
        else dev.logical.push({ name: shortIf(i.name), addr: a });
      }
    }
    devices.push(dev);
  }
  const links: DiagramLink[] = [];
  for (const l of net.links.values()) {
    const end = (p: typeof l.a): DiagramEnd => ({ device: p.device.id, port: p.short, addr: portAddr.get(`${p.device.id}/${p.name}`) });
    links.push({ id: l.id, cable: l.cable, up: l.isUp, a: end(l.a), b: end(l.b) });
  }
  return { name, devices, links, notes };
}

// ------------------------------------------------------------------ options

export interface DiagramPalette {
  background: string;
  label: string;
  secondary: string;
  wire: string;
  halo: string;
  pill: string;
  pillText: string;
}

/** Clean print style: white paper, dark text, flat icons. */
export const PAPER: DiagramPalette = {
  background: "#ffffff",
  label: "#1d1d1f",
  secondary: "#5b5f67",
  wire: "#3a3d44",
  halo: "#ffffff",
  pill: "#eef1f5",
  pillText: "#3a3d44",
};

export interface DiagramOptions {
  /** "diagram": flat, labelled, print-friendly. "canvas": the editor's look. */
  style: "diagram" | "canvas";
  palette: DiagramPalette;
  portLabels: boolean;
  addresses: boolean;
  notes: boolean;
  /** Title block above and cable legend below (export only). */
  legend: boolean;
  /** null leaves the background transparent. */
  background: string | null;
  font?: string;
}

export const DEFAULT_OPTIONS: DiagramOptions = {
  style: "diagram",
  palette: PAPER,
  portLabels: true,
  addresses: true,
  notes: true,
  legend: true,
  background: PAPER.background,
};

const FONT = `-apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Helvetica, Arial, sans-serif`;

// ------------------------------------------------------------------ helpers

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const n = (v: number) => (Math.round(v * 100) / 100).toString();

/** Rough text width for the system UI font, good enough for layout and bounds. */
export function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) w += /[ .,:;'|!il1]/.test(ch) ? 0.3 : /[A-Z0-9mwMW@#%]/.test(ch) ? 0.66 : 0.55;
  return w * size;
}

export function cableStyle(cable: CableType, wire: string): { color: string; dash?: string; width: number } {
  switch (cable) {
    case "crossover":
      return { color: wire, dash: "7 4", width: 1.8 };
    case "fiber":
      return { color: "#ff9500", width: 2 };
    case "serial":
      return { color: "#ff3b30", width: 2, dash: "12 3 2 3" };
    case "console":
      return { color: "#5ac8fa", width: 1.8, dash: "2 4" };
    case "wireless":
      return { color: "#0a84ff", width: 1.5, dash: "1 5" };
    default:
      return { color: wire, width: 1.8 };
  }
}

/** Host part of an address for end labels: ".1" on a /24 or longer, the full address otherwise. */
function hostPart(a: DiagramAddr): string {
  return a.prefix >= 24 ? `.${a.ip.split(".")[3]}` : a.ip;
}

interface Geom {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  len: number;
  ux: number;
  uy: number;
}

function linkGeometry(model: DiagramModel): Map<string, Geom> {
  const byId = new Map(model.devices.map((d) => [d.id, d]));
  const groups = new Map<string, DiagramLink[]>();
  for (const l of model.links) {
    const key = [l.a.device, l.b.device].sort().join("|");
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  const out = new Map<string, Geom>();
  for (const l of model.links) {
    const a = byId.get(l.a.device);
    const b = byId.get(l.b.device);
    if (!a || !b) continue;
    // Parallel links between the same two devices are spread apart.
    const sib = groups.get([l.a.device, l.b.device].sort().join("|"))!;
    const off = (sib.indexOf(l) - (sib.length - 1) / 2) * 14;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    out.set(l.id, { x1: a.x + nx * off, y1: a.y + ny * off, x2: b.x + nx * off, y2: b.y + ny * off, len, ux: dx / len, uy: dy / len });
  }
  return out;
}

function deviceLines(d: DiagramDevice, o: DiagramOptions): { text: string; cls: "name" | "sub" }[] {
  const lines: { text: string; cls: "name" | "sub" }[] = [{ text: d.hostname, cls: "name" }];
  if (o.style === "diagram") lines.push({ text: d.model, cls: "sub" });
  if (o.addresses) {
    if (d.address) lines.push({ text: `${d.address.ip}/${d.address.prefix}`, cls: "sub" });
    for (const l of d.logical.slice(0, 4)) lines.push({ text: `${l.name} ${l.addr.ip}/${l.addr.prefix}`, cls: "sub" });
    if (d.logical.length > 4) lines.push({ text: `+${d.logical.length - 4} more`, cls: "sub" });
  }
  return lines;
}

/** Half width, and extent above and below the centre, of a device's icon and text. */
function deviceBox(d: DiagramDevice, o: DiagramOptions): { hw: number; top: number; bottom: number } {
  const lines = deviceLines(d, o);
  const w = Math.max(...lines.map((l) => textWidth(l.text, l.cls === "name" ? 12 : 10.5)));
  return { hw: Math.max(27, w / 2 + 2), top: 30, bottom: 40 + (lines.length - 1) * 13 + 4 };
}

function glyph(d: DiagramDevice, o: DiagramOptions): string {
  const c = KIND_COLOR[d.kind] ?? KIND_COLOR.pc;
  const r = d.kind === "router" ? 20 : 10;
  const path = GLYPH[d.kind] ?? GLYPH.pc;
  // Same artwork as DeviceGlyph: a 40x44 viewBox drawn 50 px wide at (-25,-28).
  const k = 50 / 40;
  const inner =
    o.style === "diagram"
      ? `<rect x="2" y="2" width="36" height="38" rx="${r}" fill="${c[1]}"/>`
      : `<rect x="2" y="3.5" width="36" height="38" rx="${r}" fill="rgba(0,0,0,.18)"/><rect x="2" y="2" width="36" height="38" rx="${r}" fill="url(#opl-g-${d.kind})"/><rect x="2.5" y="2.5" width="35" height="37" rx="${r - 0.5}" fill="none" stroke="rgba(255,255,255,.28)"/>`;
  return `<g transform="translate(-25 -28) scale(${k})"${d.powered ? "" : ` opacity="0.45"`}>${inner}<path d="${path}" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 -1)"/></g>`;
}

function wrap(text: string, maxChars: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      if (!word) continue;
      if (line && (line + " " + word).length > maxChars) {
        out.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    out.push(line);
  }
  return out;
}

const NOTE_FILL: Record<string, string> = { yellow: "#fff6b3", blue: "#d7ebff", green: "#d9f5df", pink: "#ffe0ea" };

// ------------------------------------------------------------------ drawing

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Content bounds in world coordinates (devices, labels, areas and notes). */
export function diagramBounds(model: DiagramModel, o: DiagramOptions = DEFAULT_OPTIONS): Box | null {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  const add = (a: number, b: number, c: number, d: number) => {
    x0 = Math.min(x0, a);
    y0 = Math.min(y0, b);
    x1 = Math.max(x1, c);
    y1 = Math.max(y1, d);
  };
  for (const d of model.devices) {
    const lines = deviceLines(d, o);
    const w = Math.max(56, ...lines.map((l) => textWidth(l.text, l.cls === "name" ? 12 : 10.5) + 8));
    add(d.x - w / 2, d.y - 32, d.x + w / 2, d.y + 34 + lines.length * 13);
  }
  for (const nt of model.notes) {
    if (nt.shape === "area") add(nt.x, nt.y - 14, nt.x + (nt.w ?? 0), nt.y + (nt.h ?? 0));
    else if (o.notes) add(nt.x, nt.y, nt.x + (nt.w ?? 220), nt.y + (nt.h ?? 110));
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** gradient defs for the canvas style (shared by every device of a kind). */
function defs(model: DiagramModel, o: DiagramOptions): string {
  if (o.style !== "canvas") return "";
  const kinds = [...new Set(model.devices.map((d) => d.kind))];
  return `<defs>${kinds
    .map((k) => {
      const c = KIND_COLOR[k] ?? KIND_COLOR.pc;
      return `<linearGradient id="opl-g-${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient>`;
    })
    .join("")}</defs>`;
}

/**
 * The drawing itself, in world coordinates (no outer <svg>). Diagram mode puts
 * this straight into the canvas; export wraps it with diagramSvg().
 */
export function diagramBody(model: DiagramModel, o: DiagramOptions = DEFAULT_OPTIONS): string {
  const p = o.palette;
  const font = o.font ?? FONT;
  const out: string[] = [defs(model, o)];
  const halo = (w: number) => `paint-order="stroke" stroke="${p.halo}" stroke-width="${w}" stroke-linejoin="round"`;

  // Areas (sites, racks, zones…) go underneath everything, larger ones first;
  // they are part of the design, so they show even when notes are hidden.
  const areas = model.notes.filter((a) => a.shape === "area" && a.w && a.h).sort((a, b) => b.w! * b.h! - a.w! * a.h!);
  for (const a of areas) {
    const k = AREA_KINDS[areaKind(a)];
    const name = a.text.split("\n")[0];
    const tab = 26 + (k.label.length + name.length) * 6.6;
    out.push(
      `<g transform="translate(${n(a.x)} ${n(a.y)})"><rect width="${n(a.w!)}" height="${n(a.h!)}" rx="16" fill="${k.color}" fill-opacity="0.06" stroke="${k.color}" stroke-opacity="0.6" stroke-width="1.5"${k.dashed ? ` stroke-dasharray="8 6"` : ""}/>` +
        `<g transform="translate(14 -12)"><rect width="${n(tab)}" height="24" rx="12" fill="${k.color}"/><text x="12" y="16" font-size="12" font-weight="600" fill="#fff"><tspan font-size="9.5" letter-spacing="0.6" fill-opacity="0.8">${esc(k.label.toUpperCase())}</tspan><tspan dx="6">${esc(name)}</tspan></text></g></g>`,
    );
  }

  // Notes go above areas, underneath devices and links.
  if (o.notes) {
    for (const nt of model.notes) {
      if (nt.shape === "area") continue;
      const w = nt.w ?? 220;
      const h = nt.h ?? 110;
      if (!nt.text.trim()) continue;
      const lines = wrap(nt.text, Math.max(8, Math.floor((w - 20) / 6.4)));
      const max = Math.max(1, Math.floor((h - 16) / 16.8));
      const shown = lines.slice(0, max);
      out.push(
        `<g transform="translate(${n(nt.x)} ${n(nt.y)})"><rect width="${n(w)}" height="${n(h)}" rx="8" fill="${NOTE_FILL[nt.color] ?? NOTE_FILL.yellow}" stroke="rgba(0,0,0,.12)" stroke-width="0.6"/><text font-size="12" fill="#1d1d1f">${shown
          .map((t, i) => `<tspan x="10" y="${n(8 + 12 + i * 16.8)}">${esc(t)}</tspan>`)
          .join("")}</text></g>`,
      );
    }
  }

  // Links.
  const geo = linkGeometry(model);
  const byId = new Map(model.devices.map((d) => [d.id, d]));
  const labels: string[] = [];
  for (const l of model.links) {
    const g = geo.get(l.id);
    if (!g) continue;
    const st = cableStyle(l.cable, p.wire);
    const dash = st.dash ? ` stroke-dasharray="${st.dash}"` : "";
    const opacity = o.style === "canvas" ? 0.75 : 1;
    out.push(`<line x1="${n(g.x1)}" y1="${n(g.y1)}" x2="${n(g.x2)}" y2="${n(g.y2)}" stroke="${st.color}" stroke-width="${st.width}"${dash} stroke-opacity="${opacity}" stroke-linecap="round"/>`);

    if (o.portLabels && g.len > 110) {
      for (const [end, sign, x, y] of [
        [l.a, 1, g.x1, g.y1],
        [l.b, -1, g.x2, g.y2],
      ] as const) {
        const dev = byId.get(end.device);
        if (!dev) continue;
        const ux = g.ux * sign;
        const uy = g.uy * sign;
        // Sit beside the line, not on it: anchor the text on the side the offset points to.
        const px = -uy;
        const py = ux;
        const anchor = px > 0.35 ? "start" : px < -0.35 ? "end" : "middle";
        const text = o.addresses && end.addr ? `${end.port} ${hostPart(end.addr)}` : end.port;
        const tw = textWidth(text, 9.5);
        const box = deviceBox(dev, o);
        const dyBase = py > 0.35 ? 9 : py < -0.35 ? -2 : 3.5;
        // Walk out from the device until the label clears its icon and text.
        let lx = 0,
          ly = 0;
        for (let d = 30; d <= Math.max(30, g.len - 40); d += 3) {
          lx = x + ux * d + px * 6;
          ly = y + uy * d + py * 6 + dyBase;
          const left = anchor === "start" ? lx : anchor === "end" ? lx - tw : lx - tw / 2;
          const r = { x0: left - x - 2, x1: left + tw - x + 2, y0: ly - 9 - y, y1: ly + 2 - y };
          const hit = r.x1 > -box.hw && r.x0 < box.hw && r.y1 > -box.top && r.y0 < box.bottom;
          if (!hit) break;
        }
        labels.push(`<text x="${n(lx)}" y="${n(ly)}" text-anchor="${anchor}" font-size="9.5" fill="${p.secondary}" ${halo(3)}>${esc(text)}</text>`);
      }
    }
    // The subnet on a routed link, in a small pill at its midpoint.
    if (o.addresses && o.style === "diagram" && l.a.addr && l.b.addr && l.a.addr.network === l.b.addr.network && l.a.addr.prefix === l.b.addr.prefix && g.len > 150) {
      const t = `${l.a.addr.network}/${l.a.addr.prefix}`;
      const w = textWidth(t, 9.5) + 12;
      const mx = (g.x1 + g.x2) / 2;
      const my = (g.y1 + g.y2) / 2;
      labels.push(`<g transform="translate(${n(mx)} ${n(my)})"><rect x="${n(-w / 2)}" y="-8" width="${n(w)}" height="16" rx="8" fill="${p.pill}" stroke="${st.color}" stroke-opacity="0.35" stroke-width="0.8"/><text y="3.3" text-anchor="middle" font-size="9.5" fill="${p.pillText}">${esc(t)}</text></g>`);
    }
  }

  // Devices.
  for (const d of model.devices) {
    const lines = deviceLines(d, o);
    const parts = [glyph(d, o)];
    // A backing behind the text so cables passing underneath don't run through the words.
    const tw = Math.max(...lines.map((l) => textWidth(l.text, l.cls === "name" ? 12 : 10.5)));
    parts.push(`<rect x="${n(-tw / 2 - 3)}" y="29" width="${n(tw + 6)}" height="${lines.length * 13 + 2}" rx="3" fill="${p.halo}"/>`);
    let y = 40;
    for (const line of lines) {
      if (line.cls === "name") parts.push(`<text y="${y}" text-anchor="middle" font-size="12" font-weight="600" fill="${p.label}" ${halo(4)}>${esc(line.text)}</text>`);
      else parts.push(`<text y="${y}" text-anchor="middle" font-size="10.5" fill="${p.secondary}" ${halo(4)}>${esc(line.text)}</text>`);
      y += 13;
    }
    out.push(`<g transform="translate(${n(d.x)} ${n(d.y)})">${parts.join("")}</g>`);
  }
  out.push(...labels);
  return `<g font-family='${font}'>${out.join("")}</g>`;
}

export interface RenderedSvg {
  svg: string;
  /** Size in CSS pixels at 1x. */
  width: number;
  height: number;
}

/** A complete, self-contained SVG document of the lab. */
export function diagramSvg(model: DiagramModel, o: DiagramOptions = DEFAULT_OPTIONS, date = new Date()): RenderedSvg {
  const p = o.palette;
  const font = o.font ?? FONT;
  const b = diagramBounds(model, o) ?? { x: 0, y: 0, w: 200, h: 100 };
  const pad = 40;
  const cables = [...new Set(model.links.map((l) => l.cable))];
  const titleH = o.legend ? 58 : 0;
  const legendH = o.legend && cables.length ? 40 : 0;
  const titleText = o.legend ? model.name || "Untitled Lab" : "";
  const sub = o.legend ? `${model.devices.length} device${model.devices.length === 1 ? "" : "s"} · ${model.links.length} link${model.links.length === 1 ? "" : "s"} · ${date.toISOString().slice(0, 10)}` : "";
  const legendW = cables.reduce((w, c) => w + 44 + textWidth(CABLE_LABEL[c], 11) + 22, 0);
  const contentW = Math.max(b.w, o.legend ? Math.max(textWidth(titleText, 18), textWidth(sub, 11), legendW) : 0);
  const width = Math.ceil(contentW + pad * 2);
  const height = Math.ceil(b.h + pad * 2 + titleH + legendH);
  // World origin so the drawing is centred horizontally below the title.
  const ox = pad + (contentW - b.w) / 2 - b.x;
  const oy = pad + titleH - b.y;

  const parts: string[] = [];
  if (o.background) parts.push(`<rect width="100%" height="100%" fill="${o.background}"/>`);
  if (o.legend) {
    parts.push(`<text x="${pad}" y="${pad + 4}" font-size="18" font-weight="700" fill="${p.label}">${esc(titleText)}</text>`);
    parts.push(`<text x="${pad}" y="${pad + 24}" font-size="11" fill="${p.secondary}">${esc(sub)}</text>`);
    parts.push(`<line x1="${pad}" y1="${pad + 36}" x2="${width - pad}" y2="${pad + 36}" stroke="${p.secondary}" stroke-opacity="0.25"/>`);
  }
  parts.push(`<g transform="translate(${n(ox)} ${n(oy)})">${diagramBody(model, o)}</g>`);
  if (legendH) {
    let x = pad;
    const y = height - pad + 6;
    const items: string[] = [`<line x1="${pad}" y1="${y - 22}" x2="${width - pad}" y2="${y - 22}" stroke="${p.secondary}" stroke-opacity="0.25"/>`];
    for (const c of cables) {
      const st = cableStyle(c, p.wire);
      items.push(`<line x1="${n(x)}" y1="${y - 4}" x2="${n(x + 34)}" y2="${y - 4}" stroke="${st.color}" stroke-width="${st.width}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ""} stroke-linecap="round"/>`);
      items.push(`<text x="${n(x + 42)}" y="${y}" font-size="11" fill="${p.secondary}">${esc(CABLE_LABEL[c])}</text>`);
      x += 44 + textWidth(CABLE_LABEL[c], 11) + 22;
    }
    parts.push(items.join(""));
  }
  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family='${font}'>${o.legend ? `<title>${esc(titleText)}</title>` : ""}${parts.join("")}</svg>\n`;
  return { svg, width, height };
}
