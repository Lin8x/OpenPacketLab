import { defineConfig, type Plugin } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

// Tauri expects a fixed port and does not want the screen cleared.
const host = process.env.TAURI_DEV_HOST;
const tauri = !!process.env.TAURI_ENV_PLATFORM;

/** The CHANGELOG section for this version (or Unreleased), used as in-app release notes. */
function releaseNotes(version: string): string {
  try {
    const text = readFileSync(new URL("./CHANGELOG.md", import.meta.url), "utf8");
    for (const v of [version, "Unreleased"]) {
      const m = new RegExp(`^## \\[?${v.replace(/\./g, "\\.")}\\]?.*$`, "m").exec(text);
      if (!m) continue;
      const rest = text.slice(m.index + m[0].length);
      const end = rest.search(/^## /m);
      return (end < 0 ? rest : rest.slice(0, end)).trim();
    }
  } catch {
    /* no changelog */
  }
  return "";
}

/**
 * Writes version.json and the service worker (src/pwa/sw.js with the list of files to keep
 * offline). Skipped for the desktop and mobile apps, which ship their files inside the app.
 */
function pwa(): Plugin {
  let outDir = "dist";
  return {
    name: "openpacketlab-pwa",
    apply: "build",
    configResolved(c) {
      outDir = c.build.outDir;
    },
    closeBundle() {
      const version = pkg.version as string;
      writeFileSync(path.join(outDir, "version.json"), JSON.stringify({ version, notes: releaseNotes(version), date: new Date().toISOString() }));
      if (tauri) return;
      const files: string[] = [];
      const hash = createHash("sha256");
      const walk = (dir: string) => {
        for (const f of readdirSync(dir).sort()) {
          const p = path.join(dir, f);
          if (statSync(p).isDirectory()) walk(p);
          else {
            const rel = "./" + path.relative(outDir, p).split(path.sep).join("/");
            if (/\/(sw\.js|version\.json|oauth\.(html|js))$/.test(rel)) continue;
            files.push(rel);
            hash.update(rel).update(readFileSync(p));
          }
        }
      };
      walk(outDir);
      files.unshift("./");
      const build = { version, files, hash: hash.digest("hex").slice(0, 16) };
      const sw = readFileSync(new URL("./src/pwa/sw.js", import.meta.url), "utf8");
      writeFileSync(path.join(outDir, "sw.js"), `self.__OPL_BUILD = ${JSON.stringify(build)};\n${sw}`);
    },
  };
}

export default defineConfig({
  plugins: [svelte(), pwa()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  clearScreen: false,
  base: "./",
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {
    target: "es2022",
    sourcemap: false,
    chunkSizeWarningLimit: 800,
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
