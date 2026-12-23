// Icon test: the section tiles, each platform's toolbar glyphs, the empty-state
// art, the app icon picker and the app icon at its real sizes.
// Run: node tests/e2e/icons.mjs [dist] [screenshot-dir]   (after npm run build)
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const dist = path.resolve(process.argv[2] ?? "dist");
const shots = path.resolve(process.argv[3] ?? "icon-screenshots");
fs.mkdirSync(shots, { recursive: true });
const port = 20000 + Math.floor(Math.random() * 20000);
const server = spawn("python3", ["-m", "http.server", String(port), "--bind", "127.0.0.1", "--directory", dist], { stdio: "ignore" });
let failed = false;
const check = (cond, m) => {
  console.log(`${cond ? "\x1b[32m✓" : "\x1b[31m✗"}\x1b[0m ${m}`);
  if (!cond) failed = true;
};

const VARIANTS = JSON.parse(fs.readFileSync(new URL("../../design/icons/app/variants.json", import.meta.url), "utf8"));
const PLATFORMS = {
  web: { viewBox: "0 0 24 24", stroked: true },
  windows: { viewBox: "0 0 24 24", stroked: false, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140" },
  android: { viewBox: "0 -960 960 960", stroked: false, userAgent: "Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile" },
};

await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch();
try {
  for (const [name, want] of Object.entries(PLATFORMS)) {
    for (const colorScheme of ["light", "dark"]) {
      const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, colorScheme, userAgent: want.userAgent });
      const page = await ctx.newPage();
      await page.goto(`http://127.0.0.1:${port}/`);
      await page.getByText("Continue with the current lab").click();
      const art = page.locator('img[src*="illustrations/"]').first();
      await art.waitFor();
      check(await art.evaluate((i) => i.decode().then(() => i.naturalWidth > 0)), `${name}, ${colorScheme}: empty-state art loads`);
      const glyph = await page.locator('.toolbar button svg').first().evaluate((s) => ({ viewBox: s.getAttribute("viewBox"), stroked: s.getAttribute("stroke") === "currentColor" }));
      check(glyph.viewBox === want.viewBox && glyph.stroked === want.stroked, `${name}, ${colorScheme}: toolbar uses the platform's glyphs`);
      await page.screenshot({ path: path.join(shots, `${name}-${colorScheme}-main.png`) });
      await page.keyboard.press("Control+k");
      await page.keyboard.type("settings");
      await page.keyboard.press("Enter");
      await page.waitForSelector(".sheet .tile");
      const tiles = await page.locator(".sheet .tile").evaluateAll((t) => t.map((e) => getComputedStyle(e).getPropertyValue("--to")));
      check(tiles.length >= 5 && new Set(tiles).size === tiles.length, `${name}, ${colorScheme}: every Settings section has its own color`);
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(shots, `${name}-${colorScheme}-settings.png`) });
      if (name === "web" && colorScheme === "light") {
        const icons = page.locator('.sheet input[name="app-icon"]');
        const ids = await icons.evaluateAll((i) => i.map((e) => e.value));
        const loaded = await page.locator(".sheet .icons img").evaluateAll((l) => Promise.all(l.map((i) => i.decode())).then(() => true, () => false));
        check(ids.length === VARIANTS.length && loaded, `The picker offers all ${VARIANTS.length} app icons`);
        await page.locator(".sheet .icons label", { hasText: "Sunset" }).click();
        const tab = () => page.evaluate(() => document.querySelector('link[rel="icon"]')?.getAttribute("href"));
        check((await tab())?.endsWith("app/sunset.png"), "Picking an icon changes the browser tab's icon");
        await page.screenshot({ path: path.join(shots, "app-icon-picker.png") });
        await page.reload();
        await page.waitForSelector(".welcome");
        check((await tab())?.endsWith("app/sunset.png"), "The picked icon is kept after a reload");
      }
      await ctx.close();
    }
  }

  // The app icon at the sizes people see it, on light, dark and colored backgrounds.
  const page = await browser.newPage({ viewport: { width: 760, height: 460 } });
  await page.goto(`http://127.0.0.1:${port}/version.json`);
  const row = [16, 24, 32].map((s) => `<img src="/favicon.svg" width="${s}">`).join("") + [48, 64, 128].map((s) => `<img src="/icon.svg" width="${s}">`).join("");
  await page.setContent(`<style>body{margin:0}div{display:flex;gap:18px;align-items:center;padding:12px 24px;height:128px}</style><div style="background:#f5f5f7">${row}</div><div style="background:#17181c">${row}</div><div style="background:linear-gradient(135deg,#f49ac1,#4a7bdc)">${row}</div>`);
  check(await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())).then(() => true, () => false)), "The app icon draws at 16 to 128 px");
  await page.screenshot({ path: path.join(shots, "app-icon-sizes.png") });
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
