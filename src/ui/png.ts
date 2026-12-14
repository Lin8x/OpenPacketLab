// Small PNG helpers for image export.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Adds a pHYs chunk so the image opens at its intended physical size: a 2x
 * export is 144 DPI, so it prints and pastes into documents at the size seen
 * on screen, only sharper. Replaces an existing pHYs chunk.
 */
export function withDpi(png: Uint8Array, dpi: number): Uint8Array {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (png.length < 33 || sig.some((b, i) => png[i] !== b)) return png;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const cv = new DataView(chunk.buffer);
  cv.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  cv.setUint32(8, ppm);
  cv.setUint32(12, ppm);
  chunk[16] = 1; // unit: metre
  cv.setUint32(17, crc32(chunk.subarray(4, 17)));
  // Walk the chunks: drop any old pHYs, insert ours after IHDR.
  const parts: Uint8Array[] = [png.subarray(0, 8)];
  let off = 8;
  while (off + 12 <= png.length) {
    const len = view.getUint32(off);
    const type = String.fromCharCode(...png.subarray(off + 4, off + 8));
    const end = off + 12 + len;
    if (end > png.length) return png;
    if (type !== "pHYs") parts.push(png.subarray(off, end));
    if (type === "IHDR") parts.push(chunk);
    off = end;
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Largest canvas the current browser engine reliably draws. WebKit (Safari, the macOS and iOS apps) caps canvases at about 16.7 megapixels. */
export function maxCanvasPixels(ua = typeof navigator === "undefined" ? "" : navigator.userAgent): number {
  const webkit = /AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg|Android/.test(ua);
  return webkit ? 16_777_216 : 120_000_000;
}

export const MAX_CANVAS_SIDE = 16_384;

/** The scale actually used: the requested one, reduced if the image would be too big to draw. */
export function fitScale(width: number, height: number, scale: number, maxPixels = maxCanvasPixels()): number {
  let s = scale;
  s = Math.min(s, MAX_CANVAS_SIDE / width, MAX_CANVAS_SIDE / height, Math.sqrt(maxPixels / (width * height)));
  return Math.max(0.1, Math.floor(s * 100) / 100);
}
