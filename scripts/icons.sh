#!/usr/bin/env bash
# Exports every icon, size and format for every platform from the layered SVGs in design/icons.
#   ./scripts/icons.sh           app icons (once one is chosen in design/mockup/mockup.json) and
#                                the empty-state illustrations
#   ./scripts/icons.sh mockup    design/mockup/index.html, to compare the app icon concepts
#   ./scripts/icons.sh glyphs    toolbar glyphs for Android and Windows (downloads both icon sets)
source "$(dirname "$0")/_lib.sh"
need_deps
case "${1:-export}" in
  export) run node scripts/icons.mjs ;;
  mockup) run node scripts/icon-mockup.mjs ;;
  glyphs)
    tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
    run npm i --prefix "$tmp" --no-audit --no-fund @material-symbols/svg-400@0.51.0 @fluentui/svg-icons@1.1.348
    run node scripts/icon-glyphs.mjs "$tmp/node_modules"
    ;;
  *) die "Unknown: $1 (use export, mockup or glyphs)" ;;
esac
ok "Icons are up to date"
