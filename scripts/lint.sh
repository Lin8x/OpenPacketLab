#!/usr/bin/env bash
# Checks formatting and lints without changing anything: Svelte/TypeScript, both Rust crates,
# shell scripts and workflow files.
source "$(dirname "$0")/_lib.sh"
need_deps
step "Types and Svelte";  run npx svelte-check --tsconfig ./tsconfig.json --fail-on-warnings
if have cargo; then
  for c in src-tauri server; do
    step "Rust ($c)"
    (cd "$c" && run cargo fmt --check && run cargo clippy --all-targets -- -D warnings)
  done
else warn "cargo not found, skipping Rust"; fi
step "Shell scripts"; for f in scripts/*.sh tests/release/*.sh; do bash -n "$f"; done
if have shellcheck; then run shellcheck -S warning scripts/*.sh; else warn "shellcheck not found, only checked the syntax"; fi
step "Workflows and JSON"
node -e 'for (const f of process.argv.slice(1)) JSON.parse(require("fs").readFileSync(f, "utf8"))' \
  package.json src-tauri/tauri.conf.json server/openapi.json packaging/portainer/templates.json packaging/altstore/source.json
if have python3; then python3 -c 'import sys, yaml; [yaml.safe_load(open(f)) for f in sys.argv[1:]]' .github/workflows/*.yml compose.yaml 2>/dev/null || warn "PyYAML not installed, skipped YAML"; fi
ok "Lint passed"
