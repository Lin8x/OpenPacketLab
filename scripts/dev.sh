#!/usr/bin/env bash
# Starts a development setup with hot reload.
#   ./dev.sh            the desktop app
#   ./dev.sh web        the web app at http://localhost:1420
#   ./dev.sh server     the web app plus the sync server at http://localhost:8080 (data in .dev-data/)
#   ./dev.sh android | ios   the mobile app on a connected device or emulator
source "$(dirname "$0")/_lib.sh"
need_deps
case "${1:-app}" in
  app) run npx tauri dev ;;
  web) run npx vite ;;
  server)
    have cargo || die "The server needs Rust (cargo)."
    run npx vite build --watch >/dev/null &
    trap 'kill $!' EXIT
    mkdir -p .dev-data
    OPL_DATA=.dev-data OPL_WEB_DIR=dist OPL_UPDATE=off OPL_SIGNUP=open run cargo run --manifest-path server/Cargo.toml -- serve ;;
  android) run npx tauri android dev ;;
  ios) run npx tauri ios dev ;;
  *) die "Unknown mode: $1 (app, web, server, android, ios)" ;;
esac
