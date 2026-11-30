#!/usr/bin/env node
// Builds the desktop release files under their stable names, and writes the release metadata.
//
//   node scripts/release-assets.mjs bundle [--target <triple>] [--out release]
//       Builds the app once, then each installer for this OS one at a time. After each one it
//       records the SHA-256 of the program inside it (the bundler stamps the package type into the
//       program, so every package has its own hash). The app checks itself against that list.
//       Writes the files with stable names, their updater signatures (.sig, when
//       TAURI_SIGNING_PRIVATE_KEY is set), BINARIES-<platform>.sha256 and updater-<platform>.json.
//
//   node scripts/release-assets.mjs metadata --version <x.y.z> --dir <assets> [--notes notes.md]
//       Merges the per-platform files into latest.json and BINARIES.sha256, and writes SHA256SUMS
//       covering every file in <dir>.
//
// Stable names mean https://github.com/Lin8x/OpenPacketLab/releases/latest/download/<name> always
// points at the newest file. See docs/install.md for the full list.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const REPO = "Lin8x/OpenPacketLab";
const BIN = "openpacketlab";

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const die = (m) => {
  console.error(`✗ ${m}`);
  process.exit(1);
};

function tauri(...a) {
  const r = spawnSync("npx", ["tauri", ...a], { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) die(`tauri ${a.join(" ")} failed`);
}

/** Release asset names. Never change these: download links and updaters depend on them. */
export function assetNames(platform, arch) {
  if (platform === "macos") return { dmg: "OpenPacketLab-macOS.dmg", app: "OpenPacketLab-macOS.app.tar.gz" };
  if (platform === "windows") {
    const a = arch === "aarch64" ? "arm64" : "x64";
    return {
      nsis: `OpenPacketLab-Windows-${a}-setup.exe`,
      msi: `OpenPacketLab-Windows-${a}.msi`,
      portable: `OpenPacketLab-Windows-${a}-portable.zip`,
    };
  }
  return {
    appimage: `OpenPacketLab-Linux-${arch}.AppImage`,
    deb: `OpenPacketLab-Linux-${arch}.deb`,
    rpm: `OpenPacketLab-Linux-${arch}.rpm`,
    tarball: `OpenPacketLab-Linux-${arch}.tar.gz`,
  };
}

/** Keys the Tauri updater looks up in latest.json: {os}-{arch}-{bundle} and {os}-{arch}. */
function updaterKeys(platform, arch, bundle) {
  const osName = { macos: "darwin", windows: "windows", linux: "linux" }[platform];
  if (platform === "macos") return ["darwin-aarch64", "darwin-x86_64", "darwin-aarch64-app", "darwin-x86_64-app"];
  const keys = [`${osName}-${arch}-${bundle}`];
  // The plain key is the fallback for builds that don't know their package type.
  if ((platform === "linux" && bundle === "appimage") || (platform === "windows" && bundle === "nsis")) keys.push(`${osName}-${arch}`);
  return keys;
}

function bundle() {
  const target = opt("target");
  const out = path.resolve(ROOT, opt("out", "release"));
  fs.mkdirSync(out, { recursive: true });
  const platform = { darwin: "macos", win32: "windows", linux: "linux" }[process.platform];
  const arch = target?.startsWith("aarch64") ? "aarch64" : target === "universal-apple-darwin" ? "universal" : os.arch() === "arm64" ? "aarch64" : "x86_64";
  const names = assetNames(platform, arch);
  const tdir = path.join(ROOT, "src-tauri", "target", ...(target ? [target] : []), "release");
  const exe = path.join(tdir, BIN + (platform === "windows" ? ".exe" : ""));
  const bdir = path.join(tdir, "bundle");
  const signing = !!process.env.TAURI_SIGNING_PRIVATE_KEY;
  const pub = fs.readFileSync(path.join(ROOT, "src-tauri", "updater.pub"), "utf8").trim();
  if (signing && !pub) die("TAURI_SIGNING_PRIVATE_KEY is set but src-tauri/updater.pub is empty. Run scripts/keys.sh.");
  // Passed as a file: JSON on the command line doesn't survive Windows shell quoting.
  const conf = path.join(os.tmpdir(), `opl-release-${process.pid}.json`);
  fs.writeFileSync(conf, JSON.stringify(signing ? { bundle: { createUpdaterArtifacts: true }, plugins: { updater: { pubkey: pub } } } : {}));
  const tflag = target ? ["--target", target] : [];

  tauri("build", "--no-bundle", ...tflag, "--config", conf);
  const binaries = [];
  const updater = {};
  const record = (asset, file) => binaries.push(`${sha256(fs.readFileSync(file))}  ${asset}`);
  const copy = (from, asset) => {
    fs.copyFileSync(from, path.join(out, asset));
    if (fs.existsSync(from + ".sig")) fs.copyFileSync(from + ".sig", path.join(out, asset + ".sig"));
    console.log(`✓ ${asset}`);
  };
  const find = (dir, re) => {
    const d = path.join(bdir, dir);
    const f = fs.existsSync(d) ? fs.readdirSync(d).find((n) => re.test(n)) : null;
    if (!f) die(`No ${re} in ${d}`);
    return path.join(d, f);
  };
  const addUpdater = (bundleType, asset) => {
    if (!signing) return;
    for (const k of updaterKeys(platform, arch, bundleType)) updater[k] = asset;
  };

  // The self-managed archives (portable zip, tarball) carry the program as built.
  const raw = fs.readFileSync(exe);
  if (platform === "windows") {
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), "opl-portable-"));
    const dir = path.join(stage, "OpenPacketLab");
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "OpenPacketLab.exe"), raw);
    fs.writeFileSync(path.join(dir, ".portable"), "This file marks a portable install. The app updates its own files here.\n");
    fs.copyFileSync(path.join(ROOT, "LICENSE"), path.join(dir, "LICENSE.txt"));
    const zip = path.join(out, names.portable);
    fs.rmSync(zip, { force: true });
    execFileSync("powershell", ["-NoProfile", "-Command", `Compress-Archive -Path '${dir}' -DestinationPath '${zip}' -CompressionLevel Optimal`]);
    binaries.push(`${sha256(raw)}  ${names.portable}`);
    console.log(`✓ ${names.portable}`);
  }
  if (platform === "linux") {
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), "opl-tar-"));
    const dir = path.join(stage, "OpenPacketLab");
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, BIN), raw, { mode: 0o755 });
    fs.writeFileSync(path.join(dir, ".tarball"), "This file marks a tarball install. The app updates its own files here.\n");
    fs.copyFileSync(path.join(ROOT, "src-tauri", "icons", "128x128@2x.png"), path.join(dir, "openpacketlab.png"));
    fs.copyFileSync(path.join(ROOT, "packaging", "linux", "openpacketlab.desktop"), path.join(dir, "openpacketlab.desktop"));
    fs.copyFileSync(path.join(ROOT, "LICENSE"), path.join(dir, "LICENSE"));
    execFileSync("tar", ["--sort=name", "--owner=0", "--group=0", "--mtime=@0", "-C", stage, "-czf", path.join(out, names.tarball), "OpenPacketLab"]);
    binaries.push(`${sha256(raw)}  ${names.tarball}`);
    console.log(`✓ ${names.tarball}`);
  }

  // All installers in one go. The bundler stamps the package type into the copy of the program
  // it packs (a same-length marker), so the hash of each package's program is the raw program
  // with that marker swapped. macOS signs the program inside the .app, so it is read from there.
  const order = { macos: ["app", "dmg"], windows: arch === "aarch64" ? ["nsis"] : ["msi", "nsis"], linux: ["deb", "rpm", "appimage"] }[platform];
  tauri("bundle", "--bundles", order.join(","), ...tflag, "--config", conf);
  const MARK = Buffer.from("__TAURI_BUNDLE_TYPE_VAR_UNK");
  const stamped = (code) => {
    const i = raw.indexOf(MARK);
    if (i < 0) die("Bundle type marker not found in the program");
    const b = Buffer.from(raw);
    b.write(code, i + MARK.length - 3, "latin1");
    return b;
  };
  const codes = { deb: "DEB", rpm: "RPM", msi: "MSI", nsis: "NSS" };
  for (const b of order) {
    if (b === "app") {
      record(names.dmg, path.join(bdir, "macos", "OpenPacketLab.app", "Contents", "MacOS", BIN));
      if (signing) {
        copy(path.join(bdir, "macos", "OpenPacketLab.app.tar.gz"), names.app);
        addUpdater("app", names.app);
      }
      continue;
    }
    // linuxdeploy rewrites the program it packs into the AppImage, so read that copy.
    if (b === "appimage") record(names[b], path.join(bdir, "appimage", "OpenPacketLab.AppDir", "usr", "bin", BIN));
    else if (codes[b]) binaries.push(`${sha256(stamped(codes[b]))}  ${names[b]}`);
    const file = { dmg: () => find("dmg", /\.dmg$/), msi: () => find("msi", /\.msi$/), nsis: () => find("nsis", /-setup\.exe$/), deb: () => find("deb", /\.deb$/), rpm: () => find("rpm", /\.rpm$/), appimage: () => find("appimage", /\.AppImage$/) }[b]();
    copy(file, names[b]);
    if (b !== "dmg") addUpdater(b, names[b]);
  }

  const tag = `${platform}-${arch}`;
  fs.writeFileSync(path.join(out, `BINARIES-${tag}.sha256`), binaries.join("\n") + "\n");
  fs.writeFileSync(path.join(out, `updater-${tag}.json`), JSON.stringify(updater, null, 2));
}

function metadata() {
  const version = opt("version") ?? die("--version is required");
  const dir = path.resolve(opt("dir") ?? die("--dir is required"));
  const notesFile = opt("notes");
  const notes = notesFile && fs.existsSync(notesFile) ? fs.readFileSync(notesFile, "utf8") : "";
  const files = fs.readdirSync(dir);

  // latest.json for the Tauri updater (and the app's own update check on every platform).
  const platforms = {};
  for (const f of files.filter((f) => /^updater-.*\.json$/.test(f))) {
    for (const [key, asset] of Object.entries(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")))) {
      const sig = path.join(dir, asset + ".sig");
      if (!fs.existsSync(sig)) die(`Missing updater signature for ${asset}`);
      platforms[key] = { url: `https://github.com/${REPO}/releases/download/v${version}/${asset}`, signature: fs.readFileSync(sig, "utf8").trim() };
    }
    fs.rmSync(path.join(dir, f));
  }
  fs.writeFileSync(path.join(dir, "latest.json"), JSON.stringify({ version, notes, pub_date: new Date().toISOString(), platforms }, null, 2) + "\n");

  // One list of official program hashes.
  const bins = files.filter((f) => /^BINARIES-.*\.sha256$/.test(f));
  const lines = bins.flatMap((f) => fs.readFileSync(path.join(dir, f), "utf8").split("\n").filter(Boolean));
  for (const f of bins) fs.rmSync(path.join(dir, f));
  fs.writeFileSync(path.join(dir, "BINARIES.sha256"), lines.sort().join("\n") + "\n");

  // SHA256SUMS over every release file (not the signature of SHA256SUMS itself).
  const sums = fs
    .readdirSync(dir)
    .filter((f) => !["SHA256SUMS", "SHA256SUMS.asc"].includes(f) && fs.statSync(path.join(dir, f)).isFile())
    .sort()
    .map((f) => `${sha256(fs.readFileSync(path.join(dir, f)))}  ${f}`);
  fs.writeFileSync(path.join(dir, "SHA256SUMS"), sums.join("\n") + "\n");
  console.log(`✓ latest.json (${Object.keys(platforms).length} updater targets), BINARIES.sha256 (${lines.length}), SHA256SUMS (${sums.length} files)`);
}

/** Adds the new .ipa to the AltStore / SideStore source (packaging/altstore/source.json). */
function altstore() {
  const version = opt("version") ?? die("--version is required");
  const dir = path.resolve(opt("dir") ?? die("--dir is required"));
  const notesFile = opt("notes");
  const ipa = path.join(dir, "OpenPacketLab-iOS.ipa");
  if (!fs.existsSync(ipa)) die("No OpenPacketLab-iOS.ipa in " + dir);
  const file = path.join(ROOT, "packaging", "altstore", "source.json");
  const src = JSON.parse(fs.readFileSync(file, "utf8"));
  const app = src.apps[0];
  const [a, b, c] = version.split("-")[0].split(".").map(Number);
  const entry = {
    version: version.split("-")[0],
    buildVersion: String(a * 1000000 + b * 1000 + c),
    date: new Date().toISOString().slice(0, 10),
    localizedDescription: notesFile && fs.existsSync(notesFile) ? fs.readFileSync(notesFile, "utf8").split("### Download")[0].trim() : `OpenPacketLab ${version}`,
    downloadURL: `https://github.com/${REPO}/releases/download/v${version}/OpenPacketLab-iOS.ipa`,
    size: fs.statSync(ipa).size,
    minOSVersion: "14.0",
    sha256: sha256(fs.readFileSync(ipa)),
  };
  app.versions = [entry, ...app.versions.filter((x) => x.version !== entry.version)].slice(0, 20);
  fs.writeFileSync(file, JSON.stringify(src, null, 2) + "\n");
  console.log(`✓ AltStore source has ${entry.version}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const cmd = args[0];
  if (cmd === "bundle") bundle();
  else if (cmd === "metadata") metadata();
  else if (cmd === "altstore") altstore();
  else die("Usage: release-assets.mjs bundle|metadata [options]");
}
