// Sync test in real browsers: two "devices" sign in to the server binary and the lab made on the
// first one opens on the second. Run after npm run build and
// cargo build --release --manifest-path server/Cargo.toml:  node tests/e2e/sync.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const bin = path.resolve("server/target/release/openpacketlab-server");
const data = fs.mkdtempSync(path.join(os.tmpdir(), "opl-sync-"));
const port = 20000 + Math.floor(Math.random() * 20000);
const url = `http://127.0.0.1:${port}/`;
const server = spawn(bin, ["serve"], { env: { ...process.env, OPL_DATA: data, OPL_LISTEN: `127.0.0.1:${port}`, OPL_WEB_DIR: path.resolve("dist"), OPL_UPDATE: "off" }, stdio: "ignore" });
let failed = false;
const check = (cond, m) => (cond ? console.log(`\x1b[32m✓\x1b[0m ${m}`) : (console.log(`\x1b[31m✗\x1b[0m ${m}`), (failed = true)));

async function settings(page) {
  await page.getByRole("button", { name: "File menu" }).click();
  await page.getByRole("menuitem", { name: /Settings/ }).click();
  await page.getByRole("button", { name: /Set up…|Manage…/ }).click();
}

for (let i = 0; i < 50 && !(await fetch(url + "readyz").then((r) => r.ok).catch(() => false)); i++) await new Promise((r) => setTimeout(r, 100));
const browser = await chromium.launch();
try {
  const errors = [];
  const a = await (await browser.newContext()).newPage();
  a.on("pageerror", (e) => errors.push(e.message));
  await a.goto(url);
  await a.locator(".samples .card").first().click();
  const labName = (await a.title()).replace(/^• /, "").replace(/ — OpenPacketLab$/, "");
  await settings(a);
  await a.getByLabel("Name").fill("dana");
  await a.getByLabel("Password").fill("correct horse");
  await a.getByRole("button", { name: "Create account" }).click();
  await a.getByText("Up to date", { exact: true }).or(a.getByText(/waiting to send/)).waitFor({ timeout: 10000 });
  check(true, "device A signs up");
  await a.getByText("Up to date", { exact: true }).waitFor({ timeout: 20000 });
  check(true, `device A synced “${labName}”`);
  check(await a.getByText("(this device)").isVisible(), "linked devices list shows this device");

  const b = await (await browser.newContext()).newPage();
  b.on("pageerror", (e) => errors.push(e.message));
  await b.goto(url);
  await b.getByRole("button", { name: "Continue with the current lab" }).click();
  await settings(b);
  await b.getByLabel("Name").fill("dana");
  await b.getByLabel("Password").fill("correct horse");
  await b.getByRole("button", { name: "Sign in", exact: true }).click();
  await b.getByText("Up to date", { exact: true }).waitFor({ timeout: 20000 });
  check((await b.locator(".group .row", { hasText: "Last seen" }).count()) === 2, "both devices are linked");
  await b.reload();
  const synced = b.locator(".rec", { hasText: labName });
  await synced.waitFor({ timeout: 10000 });
  check(true, "the lab shows under Synced labs on device B");
  await synced.click();
  await b.waitForFunction((n) => document.title.includes(n), labName);
  check(true, `device B opened “${labName}”`);
  check(errors.length === 0, `no page errors${errors.length ? ": " + errors.join("; ") : ""}`);
} catch (e) {
  console.error(e);
  failed = true;
} finally {
  await browser.close();
  server.kill();
  fs.rmSync(data, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
