#!/usr/bin/env bash
# Formats the code: both Rust crates with rustfmt.
# (The web code has no formatter configured; its style is checked by svelte-check.)
source "$(dirname "$0")/_lib.sh"
have cargo || die "cargo not found"
for c in src-tauri src-tauri/plugins/opl-native server; do (cd "$c" && run cargo fmt); done
ok "Formatted"
