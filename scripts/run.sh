#!/usr/bin/env bash
# Runs OpenPacketLab straight from the source code.
#   ./scripts/run.sh             the desktop app, with hot reload
#   ./scripts/run.sh --web       in your browser at http://localhost:1420, with hot reload
#   ./scripts/run.sh --release   an optimized desktop build (slower to start the first time)
# Installs npm dependencies on the first run.
source "$(dirname "$0")/_lib.sh"
mode=app
for a in "$@"; do
  case "$a" in
    --web) mode=web ;;
    --release) mode=release ;;
    -h|--help) sed -n '2,6p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "Unknown option: $a (use --web or --release)" ;;
  esac
done
have node || die "Node.js 20+ is required: https://nodejs.org"
need_deps

if [[ "$mode" != web ]]; then
  if ! have cargo; then
    warn "Rust is not installed, so the desktop app can't be built. Opening the web version instead."
    echo "  Install Rust for the desktop app: https://rustup.rs"
    mode=web
  elif [[ "$(uname)" == Linux ]] && ! pkg-config --exists webkit2gtk-4.1 2>/dev/null; then
    warn "WebKitGTK is missing, so the desktop app can't be built. Opening the web version instead."
    echo "  Debian/Ubuntu: sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev patchelf"
    mode=web
  fi
fi

case "$mode" in
  app)
    step "Starting the desktop app (the first build takes a few minutes)"
    run npx tauri dev ;;
  release)
    step "Building an optimized desktop app"
    run npx tauri build --no-bundle
    bin="src-tauri/target/release/openpacketlab"
    [[ -x "$bin" ]] || bin="src-tauri/target/release/openpacketlab.exe"
    [[ "$(uname)" == Darwin && -d "src-tauri/target/release/bundle/macos/OpenPacketLab.app" ]] && bin="src-tauri/target/release/bundle/macos/OpenPacketLab.app/Contents/MacOS/openpacketlab"
    run "$bin" ;;
  web)
    step "Starting the web version at http://localhost:1420"
    run npx vite --open ;;
esac
