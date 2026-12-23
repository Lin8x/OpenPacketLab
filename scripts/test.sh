#!/usr/bin/env bash
# Runs the tests.
#   ./test.sh [name] [--watch]   unit tests (engine, CLI, sync, backups, updates), optionally filtered
#   ./test.sh all                everything that runs on this machine: unit tests, both Rust crates,
#                                sync through the real server, the PWA and sync browser tests,
#                                the installer test and a Docker smoke test (each skipped if its
#                                tools are missing)
source "$(dirname "$0")/_lib.sh"
need_deps
if [[ "${1:-}" != "all" ]]; then
  if [[ "${1:-}" == "--watch" ]]; then shift; run npx vitest "$@"; else run npx vitest run "$@"; fi
  exit
fi
skipped=()
step "Unit tests"; run npx vitest run
if have cargo; then
  step "Desktop shell (Rust)"; (cd src-tauri && run cargo test --locked)
  step "Sync server (Rust)"; (cd server && run cargo test --locked && run cargo build --release --locked)
  step "Two devices syncing through the server"; run npx vitest run tests/sync-server.test.ts
else skipped+=("Rust tests (no cargo)"); fi
step "Web build"; run npx vite build
if node -e 'require("playwright")' 2>/dev/null; then
  step "PWA: offline and updates"; run node tests/e2e/pwa.mjs
  step "Layouts at every window shape"; run node tests/e2e/layouts.mjs
  step "Icons on every platform"; run node tests/e2e/icons.mjs dist "$(mktemp -d)"
  [[ -x server/target/release/openpacketlab-server ]] && { step "Sync in two browsers"; run node tests/e2e/sync.mjs; }
else skipped+=("browser tests (npm i --no-save playwright)"); fi
if [[ -d release ]] && ls release/OpenPacketLab-Linux-*.tar.gz >/dev/null 2>&1; then
  step "install.sh"; run tests/release/installer.test.sh release
else skipped+=("installer test (run ./scripts/build.sh release first)"); fi
if have docker && docker info >/dev/null 2>&1; then
  step "Docker image"; run ./scripts/docker.sh test
else skipped+=("Docker smoke test (no Docker)"); fi
for s in "${skipped[@]}"; do warn "skipped: $s"; done
ok "Tests passed"
