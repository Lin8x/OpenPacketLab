// Exports every icon from the layered SVGs in design/icons. Run ./scripts/icons.sh.
//
//   design/icons/app/icon.svg       the app icon's layers (background, object, small, mono)
//   design/icons/app/variants.json  the icons people can choose, as gradient colors
//   design/icons/illustrations/     empty-state art
//
// Everything is drawn from the vectors at its final size; nothing is resized.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { GRID, PAD, parts, squircle } from "./icon-tile.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const at = (...p) => path.join(root, ...p);
const read = (...p) => fs.readFileSync(at(...p), "utf8");
let count = 0;
function write(file, data) {
  fs.mkdirSync(path.dirname(at(file)), { recursive: true });
  fs.writeFileSync(at(file), data);
  count++;
}

// Drawing -------------------------------------------------------------------

const variants = JSON.parse(read("design/icons/app/variants.json"));
const source = parts(read("design/icons/app/icon.svg"));

/** One top-level layer of the source by id, made visible. */
function layer(id) {
  const m = source.body.match(new RegExp(`\\n  <g id="${id}"[^>]*>([\\s\\S]*?)\\n  </g>`));
  if (!m) throw new Error(`icon.svg has no "${id}" layer`);
  return `<g>${m[1]}</g>`;
}

/** The defs with a variant's colors put into the named gradients. */
function defsFor(v) {
  let defs = source.defs;
  for (const [id, colors] of Object.entries(v.stops)) {
    let i = 0;
    const next = defs.replace(new RegExp(`(<linearGradient id="${id}"[^>]*>)([\\s\\S]*?)(</linearGradient>)`), (_, a, stops, z) => a + stops.replace(/stop-color="[^"]+"/g, (s) => (colors[i] ? `stop-color="${colors[i++]}"` : s)) + z);
    if (i !== colors.length) throw new Error(`${v.id}: gradient "${id}" takes a different number of colors`);
    defs = next;
  }
  if (v.light !== undefined) defs = defs.replace(/(id="light"[\s\S]*?stop-opacity=")[^"]+/, `$1${v.light}`);
  return defs;
}

const svg = (view, defs, body, w = view[2], h = view[3]) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view.join(" ")}" width="${w}" height="${h}"><defs>${defs}</defs>${body}</svg>\n`;
const FULL = [0, 0, GRID, GRID];
const TILE = [PAD, PAD, GRID - 2 * PAD, GRID - 2 * PAD];
/** 32 px and below has little room, so the tile fills more of the canvas. */
const SNUG = [PAD - 26, PAD - 20, GRID - 2 * PAD + 52, GRID - 2 * PAD + 52];

const monoIn = (color) => layer("mono").replaceAll("#000", color);
const flatGlyph = (v) => monoIn(v.glyph).replace("<g>", `<g fill="${v.glyph}" transform="translate(512 512) scale(.86) translate(-512 -520)">`);
const object = (v) => (v.flat ? flatGlyph(v) : layer("object"));
const small = (v) => (v.flat ? monoIn(v.glyph).replace("<g>", `<g fill="${v.glyph}">`) : layer("small"));

const TILE_DEFS = `<clipPath id="tile"><path d="${squircle()}"/></clipPath><linearGradient id="tileEdge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".35" stop-color="#fff" stop-opacity=".08"/><stop offset="1" stop-color="#000" stop-opacity=".14"/></linearGradient><filter id="tileShadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="10" stdDeviation="10" flood-color="#000" flood-opacity=".3"/></filter>`;

/** The icon on its tile, on Apple's grid. */
const tiled = (v) =>
  svg(FULL, defsFor(v) + TILE_DEFS, `<path d="${squircle()}" fill="#888" filter="url(#tileShadow)"/><g clip-path="url(#tile)">${layer("background")}${object(v)}<path d="${squircle()}" fill="none" stroke="url(#tileEdge)" stroke-width="8"/></g>`);
/** The simple version for small sizes. Plain shapes only: some Linux desktops can't draw filters or clips. */
const tiledSmall = (v, view = SNUG) =>
  svg(view, defsFor(v), `<path d="${squircle()}" fill="url(#bg)"/>${small(v)}`);
/** Edge to edge, for platforms that cut the shape themselves. */
const bleed = (v, scale = 1) =>
  svg(TILE, defsFor(v), layer("background") + `<g transform="translate(512 512) scale(${scale}) translate(-512 -512)">${object(v)}</g>`);

const image = (s, width) => new Resvg(s, { fitTo: { mode: "width", value: width } }).render();
const png = (s, width) => image(s, width).asPng();
const at32 = (v, px) => png(px <= 32 ? tiledSmall(v) : tiled(v), px);

// Containers ----------------------------------------------------------------

const crcTable = Int32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  let c = -1;
  for (const b of body) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeInt32BE(~c, body.length + 4);
  return out;
}
/** A PNG with no alpha channel, which the App Store requires. */
function opaquePng(s, width) {
  const im = image(s, width);
  const px = im.pixels;
  const raw = Buffer.alloc(im.height * (1 + im.width * 3));
  let o = 0;
  for (let y = 0, i = 0; y < im.height; y++) {
    const row = o;
    raw[o++] = 1; // each byte is stored as its difference from the pixel to the left
    for (let x = 0; x < im.width; x++, i += 4) for (let c = 0; c < 3; c++) raw[o++] = px[i + c] - (o - row > 4 ? px[i + c - 4] : 0);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(im.width, 0);
  head.writeUInt32BE(im.height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

function ico(entries) {
  const head = Buffer.alloc(6 + 16 * entries.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(entries.length, 4);
  let offset = head.length;
  entries.forEach(([size, data], i) => {
    const e = 6 + 16 * i;
    head[e] = head[e + 1] = size & 255;
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...entries.map(([, d]) => d)]);
}

/** The run-length encoding .icns uses for its 16 and 32 px images, one color channel at a time. */
function packed(channel) {
  const out = [];
  for (let i = 0; i < channel.length; ) {
    let run = 1;
    while (run < 130 && channel[i + run] === channel[i]) run++;
    if (run >= 3) {
      out.push(run + 125, channel[i]);
      i += run;
      continue;
    }
    const from = i;
    while (i < channel.length && i - from < 128 && !(channel[i] === channel[i + 1] && channel[i] === channel[i + 2])) i++;
    out.push(i - from - 1, ...channel.slice(from, i));
  }
  return Buffer.from(out);
}
function icns(v) {
  const entry = (type, data) => {
    const h = Buffer.alloc(8);
    h.write(type, 0, "latin1");
    h.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([h, data]);
  };
  const classic = (rgb, mask, size) => {
    const im = image(tiledSmall(v), size);
    const px = im.pixels;
    const channel = (c) => Array.from({ length: size * size }, (_, i) => (px[i * 4 + 3] ? Math.min(255, Math.round((px[i * 4 + c] * 255) / px[i * 4 + 3])) : 0));
    return [entry(rgb, Buffer.concat([0, 1, 2].map((c) => packed(channel(c))))), entry(mask, Buffer.from(Array.from({ length: size * size }, (_, i) => px[i * 4 + 3])))];
  };
  const body = Buffer.concat([
    ...classic("is32", "s8mk", 16),
    ...classic("il32", "l8mk", 32),
    ...[["ic11", 32], ["ic12", 64], ["ic07", 128], ["ic13", 256], ["ic08", 256], ["ic14", 512], ["ic09", 512], ["ic10", 1024]].map(([t, s]) => entry(t, at32(v, s))),
  ]);
  return entry("icns", body);
}

// Exports -------------------------------------------------------------------

function illustrations() {
  for (const f of fs.readdirSync(at("design/icons/illustrations"))) {
    const p = parts(read("design/icons/illustrations", f));
    const art = p.body.match(/\n  <g id="object">([\s\S]*?)\n  <\/g>/)[1];
    write(`public/illustrations/${f.replace(".svg", ".png")}`, png(svg([130, 130, 764, 764], p.defs, art), 256));
  }
}

function web(v) {
  write("public/icon.svg", tiled(v));
  write("public/favicon.svg", tiledSmall(v));
  write("public/favicon.ico", ico([16, 32, 48].map((s) => [s, at32(v, s)])));
  write("public/icons/icon-192.png", png(tiled(v), 192));
  write("public/icons/icon-512.png", png(tiled(v), 512));
  write("public/icons/maskable-512.png", opaquePng(bleed(v, 0.84), 512));
  write("public/icons/monochrome-512.png", png(svg(TILE, "", layer("mono")), 512));
  write("public/icons/apple-touch-icon.png", opaquePng(bleed(v), 180));
  // The icons Settings offers. The desktop app also uses these for the dock and window.
  for (const o of variants) write(`public/icons/app/${o.id}.png`, png(tiled(o), 256));
}

function desktop(v) {
  const dir = "src-tauri/icons";
  for (const s of [16, 24, 32, 48, 64, 128, 256, 512]) write(`packaging/linux/icons/hicolor/${s}x${s}/apps/openpacketlab.png`, at32(v, s));
  write("packaging/linux/icons/hicolor/scalable/apps/openpacketlab.svg", tiledSmall(v));
  write("packaging/linux/icons/hicolor/symbolic/apps/openpacketlab-symbolic.svg", svg([100, 140, 824, 824], "", layer("mono"), 16, 16));
  for (const [name, s] of [["16x16", 16], ["24x24", 24], ["32x32", 32], ["48x48", 48], ["64x64", 64], ["128x128", 128], ["128x128@2x", 256], ["icon", 512]]) write(`${dir}/${name}.png`, at32(v, s));
  write(`${dir}/icon.icns`, icns(v));
  // Tauri uses the first entry for the window, so 32 px leads.
  write(`${dir}/icon.ico`, ico([32, 16, 20, 24, 40, 48, 64, 96, 128, 256].map((s) => [s, at32(v, s)])));
  for (const s of [30, 44, 71, 89, 107, 142, 150, 284, 310]) write(`${dir}/Square${s}x${s}Logo.png`, at32(v, s));
  write(`${dir}/StoreLogo.png`, at32(v, 50));
  // Start menu tiles sit on Windows' own colored square, so they hold only the object.
  const start = (scale) => svg(TILE, defsFor(v), `<g transform="translate(512 512) scale(${scale}) translate(-512 -512)">${object(v)}</g>`);
  write(`${dir}/start/Tile150.png`, png(start(0.8), 300));
  write(`${dir}/start/Tile70.png`, png(start(1), 140));
}

function android(v) {
  const res = "src-tauri/gen/android/app/src/main/res";
  // Adaptive layers are 108 dp with the middle 72 dp visible: the tile maps to those 72.
  const span = (GRID - 2 * PAD) * 1.5;
  const LAYER = [512 - span / 2, 512 - span / 2, span, span];
  const circle = `<clipPath id="round"><circle cx="512" cy="512" r="412"/></clipPath>`;
  const D = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  const color = (id, o) => [...defsFor(o).match(new RegExp(`id="${id}"[\\s\\S]*?</linearGradient>`))[0].matchAll(/stop-color="([^"]+)"/g)].map((m) => m[1]);
  const xml = (body) => `<?xml version="1.0" encoding="utf-8"?>\n<!-- Written by scripts/icons.sh -->\n${body}\n`;
  for (const o of variants) {
    const n = o.id === v.id ? "ic_launcher" : `ic_launcher_${o.id}`;
    // Recolored backgrounds share the default object; only a changed object needs its own art.
    const own = o.id === v.id || o.flat || Object.keys(o.stops).some((k) => k !== "bg");
    const [top, bottom] = color("bg", o);
    write(`${res}/drawable/${n}_background.xml`, xml(`<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">\n    <gradient android:angle="270" android:startColor="${top}" android:endColor="${bottom}" />\n</shape>`));
    const adaptive = xml(`<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/${n}_background" />
    <foreground android:drawable="@mipmap/${own ? n : "ic_launcher"}_foreground" />
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />
</adaptive-icon>`);
    write(`${res}/mipmap-anydpi-v26/${n}.xml`, adaptive);
    write(`${res}/mipmap-anydpi-v26/${n}_round.xml`, adaptive);
    for (const [d, k] of Object.entries(D)) {
      if (o.id !== v.id && d !== "xxhdpi") continue; // Android scales the alternates from one size
      const dir = `${res}/mipmap-${d}`;
      if (own) write(`${dir}/${n}_foreground.png`, png(svg(LAYER, defsFor(o), `<g transform="translate(512 512) scale(.88) translate(-512 -512)">${object(o)}</g>`), 108 * k));
      write(`${dir}/${n}.png`, png(tiled(o), 48 * k));
      write(`${dir}/${n}_round.png`, png(svg(FULL, defsFor(o) + circle, `<g clip-path="url(#round)">${layer("background")}<g transform="translate(512 512) scale(.86) translate(-512 -512)">${object(o)}</g></g>`), 48 * k));
      if (o.id === v.id) {
        write(`${dir}/ic_launcher_monochrome.png`, png(svg(LAYER, "", layer("mono").replace("<g>", `<g transform="translate(512 512) scale(.8) translate(-512 -520)">`)), 108 * k));
        fs.rmSync(at(dir, "ic_launcher_background.png"), { force: true });
      }
    }
  }
  // One launcher alias per icon; the app enables the chosen one (NativePlugin.kt).
  const manifest = "src-tauri/gen/android/app/src/main/AndroidManifest.xml";
  const aliases = variants.map((o) => {
    const n = o.id === v.id ? "ic_launcher" : `ic_launcher_${o.id}`;
    return `        <activity-alias
            android:name=".Icon_${o.id}"
            android:targetActivity=".MainActivity"
            android:enabled="${o.id === v.id}"
            android:exported="true"
            android:icon="@mipmap/${n}"
            android:roundIcon="@mipmap/${n}_round"
            android:banner="@drawable/tv_banner"
            android:label="@string/main_activity_title">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />
            </intent-filter>
        </activity-alias>\n`;
  });
  write(manifest, read(manifest).replace(/(<!-- app icons[^\n]*\n)[\s\S]*?( *<!-- end app icons -->)/, (_, a, z) => a + aliases.join("") + z));
  write(`${res}/drawable-xhdpi/tv_banner.png`, opaquePng(banner(v, 640, 360, 0.56), 320));
}

function ios(v) {
  const dir = "src-tauri/ios-icons";
  fs.rmSync(at(dir), { recursive: true, force: true });
  const set = (name, images) => write(`${dir}/${name}.appiconset/Contents.json`, `${JSON.stringify({ images, info: { author: "xcode", version: 1 } }, null, 2)}\n`);
  const one = (filename, appearance) => ({ ...(appearance && { appearances: [{ appearance: "luminosity", value: appearance }] }), filename, idiom: "universal", platform: "ios", size: "1024x1024" });
  const by = (id) => variants.find((x) => x.id === id);
  for (const o of variants) {
    const name = o.id === v.id ? "AppIcon" : `AppIcon-${o.id}`;
    write(`${dir}/${name}.appiconset/icon.png`, opaquePng(bleed(o), 1024));
    if (o.id !== v.id) {
      set(name, [one("icon.png")]);
      continue;
    }
    write(`${dir}/${name}.appiconset/dark.png`, opaquePng(bleed(by("dark")), 1024));
    // iOS colors the tinted icon itself, from a grayscale image on black.
    const gray = `<filter id="gray" x="0" y="0" width="1" height="1"><feColorMatrix type="saturate" values="0"/></filter>`;
    write(`${dir}/${name}.appiconset/tinted.png`, opaquePng(svg(TILE, defsFor(v) + gray, `<rect width="1024" height="1024" fill="#000"/><g filter="url(#gray)"><rect width="1024" height="1024" fill="#000"/>${object(v)}</g>`), 1024));
    set(name, [one("icon.png"), one("dark.png", "dark"), one("tinted.png", "tinted")]);
  }
}

/** Wide art with the icon's object and the name: TV banner, store feature graphic, social preview. */
function banner(v, w, h, scale = 0.7) {
  const mark = read("design/icons/wordmark.svg");
  const [, , mw, mh] = mark.match(/viewBox="([^"]+)"/)[1].split(" ").map(Number);
  const art = h * scale;
  const text = w - art - h * 0.36;
  const k = Math.min(text / mw, (h * 0.2) / 80);
  const left = (w - art - h * 0.06 - mw * k) / 2;
  const bg = `<g transform="scale(${w / GRID} ${h / GRID})">${layer("background")}</g>`;
  return svg([0, 0, w, h], defsFor(v), `${bg}<g transform="translate(${left} ${(h - art) / 2}) scale(${art / 700}) translate(-162 -162)">${object(v)}</g><g fill="#fff" transform="translate(${left + art + h * 0.06} ${h / 2 - (mh * k) / 2}) scale(${k})">${mark.match(/<path[^>]*>/)[0]}</g>`);
}

function stores(v) {
  write("packaging/store/google-play-512.png", opaquePng(bleed(v), 512));
  write("packaging/store/google-play-feature-1024x500.png", opaquePng(banner(v, 1024, 500), 1024));
  write("packaging/store/app-store-1024.png", opaquePng(bleed(v), 1024));
  write("docs/images/social-preview.png", opaquePng(banner(v, 1280, 640), 1280));
}

illustrations();
const { appIcon } = JSON.parse(read("design/mockup/mockup.json"));
if (appIcon.chosen || process.argv.includes("--app")) {
  const v = variants[0];
  web(v);
  desktop(v);
  android(v);
  ios(v);
  stores(v);
} else console.log("No app icon chosen yet in design/mockup/mockup.json, so app icons were left alone.");
console.log(`${count} files written`);
