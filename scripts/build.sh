#!/usr/bin/env bash
# Builds the app. ./build.sh [target]
#   web                     static site in dist/ (what Docker serves)
#   app                     desktop installers for this machine
#   deb rpm appimage dmg msi nsis   one desktop installer type
#   release                 the release files for this machine, with stable names, in release/
#   server                  the sync server binary (server/target/release/openpacketlab-server)
#   docker                  the container image for this machine (openpacketlab:local)
#   android                 OpenPacketLab.apk (needs the Android SDK and NDK)
#   ios                     OpenPacketLab-iOS.ipa, unsigned (macOS with Xcode)
#   ios-xcode               OpenPacketLab-iOS-Xcode.zip, the project anyone can build in Xcode
source "$(dirname "$0")/_lib.sh"
need_deps
case "${1:-web}" in
  web) run npx vite build
       ok "Built dist/ ($(du -sh dist | cut -f1))" ;;
  app) run npx tauri build
       ok "Installers are in src-tauri/target/release/bundle/" ;;
  deb|rpm|appimage|dmg|msi|nsis)
       run npx tauri build --bundles "$1"
       ok "Built in src-tauri/target/release/bundle/$1/" ;;
  release) run node scripts/release-assets.mjs bundle "${@:2}"
       ok "Release files are in release/" ;;
  server) run cargo build --release --locked --manifest-path server/Cargo.toml
       ok "Built server/target/release/openpacketlab-server" ;;
  docker) run docker build -t openpacketlab:local .
       ok "Built openpacketlab:local ($(docker image inspect -f '{{.Size}}' openpacketlab:local | awk '{printf "%.1f MB", $1/1e6}'))" ;;
  android) run ./scripts/android.sh ;;
  ios) run ./scripts/ios.sh ipa ;;
  ios-xcode) run ./scripts/ios.sh xcode ;;
  *) die "Unknown target: $1 (web, app, deb, rpm, appimage, dmg, msi, nsis, release, server, docker, android, ios, ios-xcode)" ;;
esac
