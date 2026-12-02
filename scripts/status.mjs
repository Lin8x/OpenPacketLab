#!/usr/bin/env node
// Read-only release overview: local checkout, main on GitHub, the latest release and what's waiting.
// Run through ./scripts/status.sh. Changes nothing except `git fetch` (skip it with --no-fetch).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "Lin8x/OpenPacketLab";
const args = process.argv.slice(2);
const asJson = args.includes("--json");
const fetchFirst = !args.includes("--no-fetch");
for (const a of args) {
  if (a === "-h" || a === "--help") {
    console.log("Usage: ./scripts/status.sh [--json] [--no-fetch]\n  Shows local, main on GitHub, the latest release and what's waiting to be released. Changes nothing.");
    process.exit(0);
  }
  if (!["--json", "--no-fetch"].includes(a)) { console.error(`Unknown option: ${a}`); process.exit(2); }
}

// Files every complete release has. Signatures (.sig), the SBOM and the like are extras.
const EXPECTED_ASSETS = [
  "OpenPacketLab-Windows-x64-setup.exe", "OpenPacketLab-Windows-x64.msi", "OpenPacketLab-Windows-x64-portable.zip",
  "OpenPacketLab-Windows-arm64-setup.exe", "OpenPacketLab-Windows-arm64-portable.zip",
  "OpenPacketLab-macOS.dmg", "OpenPacketLab-macOS.app.tar.gz",
  "OpenPacketLab-Linux-x86_64.AppImage", "OpenPacketLab-Linux-x86_64.deb", "OpenPacketLab-Linux-x86_64.rpm", "OpenPacketLab-Linux-x86_64.tar.gz",
  "OpenPacketLab-Linux-aarch64.AppImage", "OpenPacketLab-Linux-aarch64.deb", "OpenPacketLab-Linux-aarch64.rpm", "OpenPacketLab-Linux-aarch64.tar.gz",
  "OpenPacketLab.apk", "OpenPacketLab-iOS.ipa", "OpenPacketLab-web.zip",
  "install.sh", "install.ps1", "latest.json", "SHA256SUMS", "SHA256SUMS.asc",
];

// ---------- helpers ----------
const git = (...a) => {
  try { return execFileSync("git", a, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return null; }
};
const tty = process.stdout.isTTY && !process.env.NO_COLOR && !asJson;
const c = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const bold = c(1), dim = c(2), red = c(31), green = c(32), yellow = c(33), blue = c(34);
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
function cmpVer(a, b) {
  const pa = SEMVER.exec(a), pb = SEMVER.exec(b);
  if (!pa || !pb) return 0;
  for (let i = 1; i <= 3; i++) if (+pa[i] !== +pb[i]) return +pa[i] - +pb[i];
  if (pa[4] === pb[4]) return 0;
  if (!pa[4]) return 1;
  if (!pb[4]) return -1;
  return pa[4].localeCompare(pb[4], "en", { numeric: true });
}
const pkgVersion = (text) => { try { return JSON.parse(text).version; } catch { return null; } };

// GitHub: gh when it's signed in, otherwise the public API.
let ghWorks = null;
let apiSource = null;
const apiErrors = [];
function haveGh() {
  if (ghWorks === null) {
    try { execFileSync("gh", ["api", "rate_limit"], { stdio: "ignore", timeout: 15000 }); ghWorks = true; }
    catch { ghWorks = false; }
  }
  return ghWorks;
}
async function api(p) {
  if (haveGh()) {
    try {
      const out = execFileSync("gh", ["api", p], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30000, maxBuffer: 64 << 20 });
      apiSource ??= "gh";
      return JSON.parse(out);
    } catch (e) { apiErrors.push(`gh api ${p}: ${String(e.stderr || e.message).trim().split("\n")[0]}`); }
  }
  try {
    const headers = { Accept: "application/vnd.github+json", "User-Agent": "openpacketlab-status" };
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`https://api.github.com/${p}`, { headers, signal: AbortSignal.timeout(20000) });
    if (!res.ok) { apiErrors.push(`${p}: HTTP ${res.status}`); return null; }
    apiSource ??= "public API";
    return await res.json();
  } catch (e) { apiErrors.push(`${p}: ${e.cause?.code || e.message}`); return null; }
}

// Commit types from the wording, since this repo doesn't use feat:/fix: prefixes. Conventional prefixes win when present.
function commitType(subject) {
  const conv = /^(\w+)(\(.+\))?!?:\s/.exec(subject);
  if (conv && /^(feat|fix|perf|docs|refactor|test|build|ci|chore|style|revert)$/.test(conv[1])) return conv[1];
  const s = subject.replace(/^[\w .+/-]{1,30}:\s+/, "").toLowerCase(); // drop "Android: " style areas
  const area = (/^([\w .+/-]{1,30}):\s/.exec(subject)?.[1] || "").toLowerCase();
  if (/^(fix|repair|correct|stop|prevent|handle)\b/.test(s) || /\bcrash|\bbug\b/.test(s)) return "fix";
  if (/^(speed up|faster|optimi[sz]e|cache)\b/.test(s)) return "perf";
  if (/^(docs?|readme|changelog)$/.test(area) || /^(docs?|document|readme)\b/.test(s)) return "docs";
  if (/^(ci|release|releases|build|scripts?|deps|dependabot)$/.test(area) || /^(bump|update (the )?dependencies|ci\b)/.test(s)) return "build";
  if (/^(add|new|support|show|record|let|allow|enable|introduce)\b/.test(s) || /^(add|new)\b/.test(subject.toLowerCase())) return "feat";
  if (/^(test|tests)$/.test(area) || /^test/.test(s)) return "test";
  return "other";
}
const TYPE_ORDER = ["feat", "fix", "perf", "docs", "refactor", "test", "build", "ci", "chore", "style", "revert", "other"];

// ---------- gather ----------
const status = { fetched: false, local: {}, main: {}, release: {}, waiting: {}, github: {} };

if (fetchFirst) status.fetched = git("fetch", "--quiet", "--tags", "--prune", "origin") !== null;

const L = status.local;
L.branch = git("rev-parse", "--abbrev-ref", "HEAD");
L.version = pkgVersion(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
L.latestTag = git("describe", "--tags", "--abbrev=0", "--match", "v[0-9]*");
L.commit = git("log", "-1", "--format=%h %s");
L.dirty = (git("status", "--porcelain") || "").split("\n").filter(Boolean).length;
const ab = git("rev-list", "--left-right", "--count", "HEAD...origin/main");
if (ab) { const [ahead, behind] = ab.split(/\s+/).map(Number); L.ahead = ahead; L.behind = behind; }

const M = status.main;
M.version = pkgVersion(git("show", "origin/main:package.json") || "");
M.commit = git("log", "-1", "--format=%h %s (%cr)", "origin/main");
M.sha = git("rev-parse", "origin/main");

const releases = (await api(`repos/${REPO}/releases?per_page=30`)) || null;
status.github.reachable = releases !== null;
status.github.source = apiSource;
if (!releases) status.github.errors = apiErrors.slice(0, 3);

const R = status.release;
let latestTagName = null;
if (releases) {
  const published = releases.filter((r) => !r.draft);
  const stable = published.filter((r) => !r.prerelease).sort((a, b) => cmpVer(b.tag_name.slice(1), a.tag_name.slice(1)))[0];
  const pre = published.filter((r) => r.prerelease).sort((a, b) => cmpVer(b.tag_name.slice(1), a.tag_name.slice(1)))[0];
  const describe = (r) => {
    const names = new Set(r.assets.map((a) => a.name));
    const missing = EXPECTED_ASSETS.filter((n) => !names.has(n));
    return {
      version: r.tag_name.replace(/^v/, ""), tag: r.tag_name, date: (r.published_at || r.created_at).slice(0, 10),
      channel: r.prerelease ? "beta" : "stable", url: r.html_url, assets: r.assets.length,
      missingAssets: missing, signed: names.has("SHA256SUMS.asc"),
    };
  };
  if (stable) { R.stable = describe(stable); latestTagName = stable.tag_name; }
  if (pre && (!stable || cmpVer(pre.tag_name.slice(1), stable.tag_name.slice(1)) > 0)) R.prerelease = describe(pre);
  status.waiting.drafts = releases.filter((r) => r.draft).map((r) => ({ tag: r.tag_name, name: r.name, url: r.html_url }));
}

// Waiting to be released: commits on origin/main since the latest release tag.
const W = status.waiting;
const base = latestTagName || L.latestTag;
W.since = base;
if (base && M.sha) {
  const log = git("log", "--no-merges", "--format=%h\x1f%s", `${base}..origin/main`) || "";
  const commits = log.split("\n").filter(Boolean).map((l) => { const [hash, subject] = l.split("\x1f"); return { hash, subject, type: commitType(subject) }; })
    .filter((x) => !/^(Release v\d|Update package manifests for v\d)/.test(x.subject));
  W.count = commits.length;
  W.groups = {};
  for (const t of TYPE_ORDER) { const g = commits.filter((x) => x.type === t); if (g.length) W.groups[t] = g; }
  // The same rule ./scripts/release.sh uses with no version given.
  const v = M.version;
  const tagged = (ver) => git("rev-parse", "-q", "--verify", `refs/tags/v${ver}`) !== null;
  // Tags newer than the latest release that haven't been published (a release build may be running).
  const rel = R.stable?.version;
  W.unpublishedTags = rel ? (git("tag", "-l", "v[0-9]*") || "").split("\n").filter(Boolean)
    .filter((t) => cmpVer(t.slice(1), rel) > 0 && !(releases || []).some((r) => r.tag_name === t)) : [];
  if (v && !tagged(v)) W.nextVersion = v;
  else if (v && SEMVER.test(v)) { const [, a, b, p] = SEMVER.exec(v); W.nextVersion = `${a}.${b}.${+p + 1}`; }
}

if (releases) {
  const pulls = await api(`repos/${REPO}/pulls?state=open&per_page=100`);
  W.releasePRs = (pulls || []).filter((p) => /^release\b/i.test(p.title) || p.labels?.some((l) => /release/i.test(l.name)))
    .map((p) => ({ number: p.number, title: p.title, url: p.html_url }));
  W.workflows = [];
  for (const wf of ["start-release.yml", "release.yml"]) {
    const runs = await api(`repos/${REPO}/actions/workflows/${wf}/runs?per_page=10`);
    // Running runs, and failures newer than the last successful run (older failures were fixed since).
    for (const r of runs?.workflow_runs || []) {
      if (r.status === "completed" && r.conclusion === "success") break;
      const running = r.status !== "completed";
      const failed = r.status === "completed" && ["failure", "timed_out", "startup_failure", "cancelled"].includes(r.conclusion);
      if (running || failed) {
        W.workflows.push({ workflow: r.name, title: r.display_title, state: running ? r.status : r.conclusion, started: r.created_at, url: r.html_url });
      }
    }
  }
}

// ---------- summary ----------
const rel = R.stable?.version;
let summary;
if (!rel) summary = status.github.reachable ? "No published release yet." : `Couldn't reach GitHub; local ${L.version}, main ${M.version ?? "unknown"}.`;
else if (!W.count && L.version === rel && M.version === rel && !L.ahead && !L.behind && !L.dirty) summary = `Up to date: local = main = release ${rel}`;
else if (!W.count) summary = `main matches release ${rel}${L.behind ? `; local is ${L.behind} commit${L.behind === 1 ? "" : "s"} behind main` : ""}${L.ahead ? `; local is ${L.ahead} ahead of main` : ""}${L.dirty ? "; local has uncommitted changes" : ""}`;
else if (W.unpublishedTags?.length) {
  const t = W.unpublishedTags.sort((a, b) => cmpVer(b.slice(1), a.slice(1)))[0];
  const run = W.workflows?.find((r) => r.workflow === "Release");
  summary = `${t} is tagged but not published yet (latest release is ${rel})${run ? `; Release workflow ${run.state}` : "; no Release workflow running"}`;
}
else summary = `main is ${W.count} commit${W.count === 1 ? "" : "s"} ahead of release ${rel} → next would be ${W.nextVersion}`;
if (rel && R.stable.missingAssets.length) summary += ` (release ${rel} is missing ${R.stable.missingAssets.length} file${R.stable.missingAssets.length === 1 ? "" : "s"})`;
status.summary = summary;

if (asJson) { console.log(JSON.stringify(status, null, 2)); process.exit(0); }

// ---------- text output ----------
const row = (k, v) => console.log(`  ${dim(k.padEnd(16))}${v}`);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

if (fetchFirst && !status.fetched) console.log(yellow("• git fetch failed; origin/main may be out of date"));
if (!fetchFirst) console.log(dim("(not fetched: origin/main is as of your last fetch)"));

console.log(bold(blue("Local")));
row("Branch", L.branch === "main" ? L.branch : yellow(L.branch));
row("Version", L.version);
row("Latest tag", L.latestTag ?? dim("none"));
row("Commit", L.commit);
row("Changes", L.dirty ? yellow(`${plural(L.dirty, "uncommitted file")}`) : green("clean"));
row("vs origin/main", L.ahead == null ? dim("unknown") : !L.ahead && !L.behind ? green("in sync") : [L.ahead && yellow(`${L.ahead} ahead`), L.behind && yellow(`${L.behind} behind`)].filter(Boolean).join(", "));

console.log(bold(blue("\nmain on GitHub")));
row("Version", M.version ?? dim("unknown"));
row("Commit", M.commit ?? dim("unknown"));

console.log(bold(blue("\nLatest release")));
if (!status.github.reachable) {
  console.log(red("  Couldn't reach GitHub, so release details are missing."));
  console.log(dim("  Sign in with `gh auth login` or set GITHUB_TOKEN (the public API can't see a private repo)."));
  for (const e of status.github.errors || []) console.log(dim(`    ${e}`));
} else if (!R.stable) console.log(dim("  No published release yet."));
else {
  const s = R.stable;
  row("Version", `${bold(s.version)} ${dim(`(${s.channel}, ${s.date})`)}`);
  row("Files", s.missingAssets.length ? red(`${s.assets} attached, missing: ${s.missingAssets.join(", ")}`) : green(`all ${EXPECTED_ASSETS.length} expected files attached (${s.assets} in total)`));
  row("SHA256SUMS.asc", s.signed ? green("attached") : red("missing"));
  row("Link", dim(s.url));
  if (R.prerelease) {
    const p = R.prerelease;
    row("Newer beta", `${bold(p.version)} ${dim(`(${p.date})`)}${p.missingAssets.length ? red(`, missing ${plural(p.missingAssets.length, "file")}`) : ""}`);
  }
}

console.log(bold(blue("\nWaiting to be released")));
if (W.count == null) console.log(dim("  Unknown (no release tag or origin/main to compare)."));
else if (!W.count) console.log(green(`  Nothing: main has no changes since ${W.since}${status.github.reachable ? "" : " (the latest tag; GitHub unreachable)"}.`));
else {
  for (const t of W.unpublishedTags || []) console.log(yellow(`  ${t} is tagged but has no published release yet`));
  console.log(`  ${plural(W.count, "commit")} on main since ${W.since}${W.unpublishedTags?.length ? "" : `, next version ${bold(W.nextVersion)}`}`);
  for (const [t, list] of Object.entries(W.groups)) {
    console.log(`  ${bold(t)}`);
    for (const x of list) console.log(`    ${dim(x.hash)} ${x.subject}`);
  }
}
if (status.github.reachable) {
  for (const d of W.drafts || []) console.log(yellow(`  Draft release: ${d.name || d.tag}  ${dim(d.url)}`));
  for (const p of W.releasePRs || []) console.log(yellow(`  Open release PR #${p.number}: ${p.title}  ${dim(p.url)}`));
  for (const r of W.workflows || []) {
    const label = ["failure", "timed_out", "startup_failure", "cancelled"].includes(r.state) ? red(r.state) : yellow(r.state);
    console.log(`  ${r.workflow} (${r.title}): ${label}  ${dim(r.url)}`);
  }
  if (!(W.drafts?.length || W.releasePRs?.length || W.workflows?.length)) console.log(dim("  No drafts, release PRs, or running or failed release workflows."));
  console.log(dim(`  (GitHub via ${status.github.source})`));
}

console.log(`\n${bold(summary)}`);
