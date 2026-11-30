// PWA test: the web build installs its service worker, works offline, and picks up a new
// deployment through "Update now" / reload. Run: node tests/e2e/pwa.mjs (after npm run build).
import { createRequire } from "node:module";
// Uses the project dev dependency, or a globally installed Playwright.
const { chromium } = createRequire(import.meta.url)("playwright");
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dist = path.resolve(process.argv[2] ?? "dist");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "opl-pwa-"));
fs.cpSync(dist, root, { recursive: true });
const port = 20000 + Math.floor(Math.random() * 20000);
const server = spawn("python3", ["-m", "http.server", String(port), "--bind", "127.0.0.1", "--directory", root], { stdio: "ignore" });
const url = `http://127.0.0.1:${port}/`;
const ok = (m) => console.log(`\x1b[32m✓\x1b[0m ${m}`);
let failed = false;
const check = (cond, m) => (cond ? ok(m) : (console.log(`\x1b[31m✗\x1b[0m ${m}`), (failed = true)));

await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(url);
  await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker.ready.then(() => true), null, { timeout: 15000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  check(await page.evaluate(() => !!navigator.serviceWorker.controller), "service worker controls the page");

  await ctx.setOffline(true);
  await page.reload();
  check((await page.title()).includes("OpenPacketLab") && (await page.locator("#app *").count()) > 10, "loads offline");
  await ctx.setOffline(false);

  // Deploy a "new version": a newer version.json and a changed service worker.
  const v = JSON.parse(fs.readFileSync(path.join(root, "version.json"), "utf8"));
  fs.writeFileSync(path.join(root, "version.json"), JSON.stringify({ ...v, version: "99.0.0", notes: "Test release" }));
  fs.writeFileSync(path.join(root, "sw.js"), fs.readFileSync(path.join(root, "sw.js"), "utf8").replace(/"hash":"[0-9a-f]+"/, '"hash":"ffffffffffffffff"'));

  // Use the app's own updater the way the About and updates screen does.
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelector(".scrim")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await page.getByRole("button", { name: "File menu" }).click();
  await page.getByRole("menuitem", { name: "About and updates" }).click();
  await page.getByRole("button", { name: "Check for updates" }).click();
  await page.getByText("Version 99.0.0 is available").waitFor({ timeout: 10000 });
  ok("finds the new version");
  check(await page.getByText("Test release").isVisible(), "shows the release notes");
  const reloaded = page.waitForEvent("load", { timeout: 30000 });
  await page.getByRole("button", { name: "Update now" }).click();
  await reloaded;
  const active = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.scriptURL ?? "");
  const swText = await page.evaluate(() => fetch("./sw.js").then((r) => r.text()));
  check(active.endsWith("sw.js") && swText.includes("ffffffffffffffff"), "installs the new version and reloads");
} finally {
  await browser.close();
  server.kill();
  fs.rmSync(root, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
