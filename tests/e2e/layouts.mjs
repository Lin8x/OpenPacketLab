// Layout test: the app picks its layout from the window's size, at every shape,
// and keeps what is open while the window is resized across all of them.
// Run: node tests/e2e/layouts.mjs [dist] [screenshot-dir]   (after npm run build)
import { createRequire } from "node:module";
// Uses the project dev dependency, or a globally installed Playwright.
const { chromium } = createRequire(import.meta.url)("playwright");
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const dist = path.resolve(process.argv[2] ?? "dist");
const shots = process.argv[3] ? path.resolve(process.argv[3]) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });

// The shapes and their sizes come from the one shared place, src/ui/breakpoints.ts.
const src = fs.readFileSync(new URL("../../src/ui/breakpoints.ts", import.meta.url), "utf8");
const SHAPES = [...src.matchAll(/\{ shape: "([a-z-]+)", label: "([^"]+)", width: (\d+), height: (\d+) \}/g)].map((m) => ({ shape: m[1], label: m[2], width: +m[3], height: +m[4] }));
if (SHAPES.length !== 6) throw new Error(`expected 6 shapes in breakpoints.ts, found ${SHAPES.length}`);

const port = 20000 + Math.floor(Math.random() * 20000);
const server = spawn("python3", ["-m", "http.server", String(port), "--bind", "127.0.0.1", "--directory", dist], { stdio: "ignore" });
const url = `http://127.0.0.1:${port}/`;
const ok = (m) => console.log(`\x1b[32m✓\x1b[0m ${m}`);
let failed = false;
const check = (cond, m) => (cond ? ok(m) : (console.log(`\x1b[31m✗\x1b[0m ${m}`), (failed = true)));

const EXPECT = {
  "narrow-tall": { nav: "bottom", panels: "sheet" },
  medium: { nav: "rail", panels: "single" },
  wide: { nav: "toolbar", panels: "both" },
  "very-wide": { nav: "toolbar", panels: "both" },
  "short-wide": { nav: "rail", panels: "single" },
  "very-short": { nav: "rail", panels: "single" },
};

/** What the page shows: the layout attributes, where the tools are, and anything off-screen. */
const inspect = (page) =>
  page.evaluate(() => {
    const html = document.documentElement;
    const vis = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
    const inView = (el) => {
      const r = el.getBoundingClientRect();
      return r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.top >= -1;
    };
    const rail = document.querySelector(".mbar.rail");
    const bottom = document.querySelector(".mbar:not(.rail)");
    const toolSeg = document.querySelector('.toolbar [aria-label="Tools"]');
    // Every visible toolbar and bar control sits inside the window (the rail may scroll).
    const off = [...document.querySelectorAll(".toolbar button, .mbar:not(.rail) button, .status button")].filter((b) => vis(b) && !inView(b)).map((b) => b.getAttribute("aria-label") || b.textContent.trim());
    const canvas = document.querySelector('[aria-label="Topology canvas"]').getBoundingClientRect();
    return {
      shape: html.dataset.shape,
      nav: html.dataset.nav,
      panels: html.dataset.panels,
      rail: vis(rail),
      bottom: vis(bottom),
      toolSeg: vis(toolSeg),
      overflowX: document.scrollingElement.scrollWidth > innerWidth + 1,
      overflowY: document.scrollingElement.scrollHeight > innerHeight + 1,
      off,
      canvas: { w: Math.round(canvas.width), h: Math.round(canvas.height) },
    };
  });

await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(url);
  await page.waitForSelector('[aria-label="Topology canvas"]');
  // Load a sample lab from the welcome sheet so there is something on the canvas.
  await page.locator(".card").first().click();
  await page.waitForTimeout(400);

  for (const s of SHAPES) {
    await page.setViewportSize({ width: s.width, height: s.height });
    await page.waitForTimeout(400);
    const r = await inspect(page);
    const want = EXPECT[s.shape];
    check(r.shape === s.shape && r.nav === want.nav && (!want.panels || r.panels === want.panels), `${s.label} (${s.width}×${s.height}): ${r.shape}, nav ${r.nav}, panels ${r.panels}`);
    check(want.nav === "bottom" ? r.bottom && !r.rail && !r.toolSeg : want.nav === "rail" ? r.rail && !r.bottom && !r.toolSeg : r.toolSeg && !r.rail && !r.bottom, `${s.label}: tools in the ${want.nav === "toolbar" ? "toolbar" : want.nav === "rail" ? "side rail" : "bottom bar"}`);
    check(!r.overflowX && !r.overflowY, `${s.label}: nothing spills past the window`);
    check(r.off.length === 0, `${s.label}: every bar button is on screen${r.off.length ? ` (off: ${r.off.join(", ")})` : ""}`);
    check(r.canvas.h >= s.height * 0.4 && r.canvas.w >= s.width * 0.4, `${s.label}: the canvas keeps most of the space (${r.canvas.w}×${r.canvas.h})`);
    if (shots) await page.screenshot({ path: path.join(shots, `${s.shape}.png`) });
  }

  // Resizing keeps the selection, the open panel, its scroll position and typed text.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(300);
  await page.locator("g.device").first().click();
  const name = page.locator(".insp .namefield");
  if (await name.count()) {
    await name.click();
    await name.press("End");
    await name.type("-x");
  }
  const lib = page.locator(".lib .body");
  await page.waitForTimeout(500);
  await lib.evaluate((el) => (el.scrollTop = 120));
  await page.waitForTimeout(100);
  const before = await page.evaluate(() => ({
    name: document.querySelector(".insp .namefield")?.value ?? null,
    libScroll: document.querySelector(".lib .body")?.scrollTop ?? 0,
  }));
  const sweep = [];
  for (let w = 1280; w >= 360; w -= 80) sweep.push([w, 800]);
  for (let h = 800; h >= 320; h -= 80) sweep.push([360, h]);
  sweep.push([844, 390], [1024, 330], [2560, 1080], [744, 1000], [1280, 800]);
  for (const [w, h] of sweep) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => ({
    name: document.querySelector(".insp .namefield")?.value ?? null,
    libScroll: document.querySelector(".lib .body")?.scrollTop ?? 0,
    library: getComputedStyle(document.querySelector('[data-panel="library"]')).visibility !== "hidden",
    inspector: getComputedStyle(document.querySelector('[data-panel="inspector"]')).visibility !== "hidden",
  }));
  check(after.library && after.inspector, "back at full size, both side panels are open again");
  check(before.name === null || after.name === before.name, `typed text survives the resize (${JSON.stringify(after.name)})`);
  check(Math.abs(after.libScroll - before.libScroll) < 2, `the library keeps its scroll position (${before.libScroll} → ${after.libScroll})`);

  // Reduce motion: switching layouts animates nothing.
  const rm = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
  const p2 = await rm.newPage();
  await p2.goto(url);
  await p2.waitForSelector('[aria-label="Topology canvas"]');
  await p2.setViewportSize({ width: 390, height: 844 });
  await p2.waitForTimeout(50);
  const anim = await p2.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
  check(anim === 0, `with Reduce motion, switching layout runs no animations (${anim})`);
} finally {
  await browser.close();
  server.kill();
}
if (failed) process.exit(1);
