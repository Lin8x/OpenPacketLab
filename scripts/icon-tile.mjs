// The one tile every icon sits on: Apple's 1024 grid, an 824 continuous-corner
// square with 100 of padding. Sources in design/icons hold only full-bleed art
// (a "background" and an "object" layer), so shape and padding can't drift.
import { Resvg } from "@resvg/resvg-js";

export const GRID = 1024;
export const PAD = 100;
const RADIUS = 185.4;

/** Continuous-corner square from `lo` to `hi`, as an SVG path. */
export function squircle(lo = PAD, hi = GRID - PAD, r = RADIUS) {
  // Bézier control distances of a continuous corner, in units of the radius.
  const k = [1.528665, 1.08849296, 0.86840694, 0.6699342, 0.06549569, 0.63149379, 0.07491139, 0.37282383, 0.16905956];
  const at = (sx, sy, x, y) => (u, v) => `${(x + sx * u * r).toFixed(1)} ${(y + sy * v * r).toFixed(1)}`;
  const out = (p) =>
    `L${p(k[0], 0)}C${p(k[1], 0)} ${p(k[2], 0)} ${p(k[3], k[4])}L${p(k[5], k[6])}` +
    `C${p(k[7], k[8])} ${p(k[8], k[7])} ${p(k[6], k[5])}L${p(k[4], k[3])}C${p(0, k[2])} ${p(0, k[1])} ${p(0, k[0])}`;
  const back = (p) =>
    `L${p(0, k[0])}C${p(0, k[1])} ${p(0, k[2])} ${p(k[4], k[3])}L${p(k[6], k[5])}` +
    `C${p(k[8], k[7])} ${p(k[7], k[8])} ${p(k[5], k[6])}L${p(k[3], k[4])}C${p(k[2], 0)} ${p(k[1], 0)} ${p(k[0], 0)}`;
  const path = out(at(-1, 1, hi, lo)) + back(at(-1, -1, hi, hi)) + out(at(1, -1, lo, hi)) + back(at(1, 1, lo, lo));
  return `M${path.slice(1)}Z`;
}

/** Splits a source SVG into its defs and its drawing. */
export function parts(svg) {
  const m = svg.match(/<defs>([\s\S]*?)<\/defs>([\s\S]*)<\/svg>/);
  if (!m) throw new Error("icon source needs one <defs> block followed by its layers");
  return { defs: m[1], body: m[2] };
}

/** The finished icon: source art clipped to the tile, with its lit edge and shadow. */
export function tile(svg) {
  const { defs, body } = parts(svg);
  const d = squircle();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GRID} ${GRID}" width="${GRID}" height="${GRID}"><defs>${defs}
<clipPath id="tile"><path d="${d}"/></clipPath>
<linearGradient id="tileEdge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".35" stop-color="#fff" stop-opacity=".08"/><stop offset="1" stop-color="#000" stop-opacity=".14"/></linearGradient>
<filter id="tileShadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="10" stdDeviation="10" flood-color="#000" flood-opacity=".3"/></filter>
</defs><path d="${d}" fill="#888" filter="url(#tileShadow)"/><g clip-path="url(#tile)">${body}<path d="${d}" fill="none" stroke="url(#tileEdge)" stroke-width="8"/></g></svg>`;
}

export const render = (svg, width) => new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().asPng();
