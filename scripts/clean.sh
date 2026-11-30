#!/usr/bin/env bash
# Removes build output. Keeps src-tauri/gen/android, which is part of the source.
#   ./clean.sh          dist, release files, Rust targets, the generated Xcode project
#   ./clean.sh --all    also node_modules
source "$(dirname "$0")/_lib.sh"
dirs=(dist release release-artifacts packaging/dist src-tauri/target server/target src-tauri/gen/apple src-tauri/gen/schemas
      src-tauri/gen/android/app/build src-tauri/gen/android/build src-tauri/gen/android/.gradle)
[[ "${1:-}" == "--all" ]] && dirs+=(node_modules)
for d in "${dirs[@]}"; do [[ -e "$d" ]] && rm -rf "$d" && ok "removed $d"; done
ok "Clean"
