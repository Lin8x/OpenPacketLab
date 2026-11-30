#!/usr/bin/env bash
# Checks that the tools needed to build and test are installed.
source "$(dirname "$0")/_lib.sh"
bad=0
check() { # label, command, required(1/0)
  local out
  if out=$(eval "$2" 2>/dev/null | head -n1) && [[ -n "$out" ]]; then ok "$(printf '%-30s' "$1") ${D}$out${N}"
  elif [[ "$3" == 1 ]]; then echo "${R}✗${N} $(printf '%-30s' "$1") ${D}missing (required)${N}"; bad=1
  else warn "$(printf '%-30s' "$1") ${D}not found (optional)${N}"; fi
}
check "Node.js 20+"           "node --version" 1
check "npm"                   "npm --version" 1
check "git"                   "git --version" 1
check "Rust (cargo)"          "cargo --version" 0
check "Docker"                "docker --version" 0
check "GitHub CLI"            "gh --version" 0
[[ "$(uname)" == Linux ]] && check "WebKitGTK 4.1" "pkg-config --modversion webkit2gtk-4.1" 0
check "Android SDK (for the APK)"   '[[ -n "${ANDROID_HOME:-}" && -d "${ANDROID_HOME:-}" ]] && echo "$ANDROID_HOME"' 0
check "Android NDK"                  '[[ -n "${NDK_HOME:-}" && -d "${NDK_HOME:-}" ]] && echo "$NDK_HOME"' 0
check "Java 17+ (for the APK)"      "java -version 2>&1 | grep -i version | head -n1" 0
[[ "$(uname)" == Darwin ]] && check "Xcode (for iOS)" "xcodebuild -version" 0
[[ "$(uname)" == Darwin ]] && check "XcodeGen (for iOS)" "xcodegen --version" 0
check "cargo-zigbuild (Docker cross builds)" "cargo-zigbuild --version" 0
check "GnuPG (verify and sign releases)" "gpg --version" 0
check "Playwright (browser tests)"   "node -e 'console.log(require(\"playwright/package.json\").version)'" 0
if have node && (( $(node -p 'process.versions.node.split(".")[0]') < 20 )); then echo "${R}✗${N} Node.js is older than 20"; bad=1; fi
[[ -d node_modules ]] && ok "npm dependencies installed" || warn "npm dependencies missing: run ./scripts/setup.sh"
if [[ "$(uname)" == Linux ]] && ! pkg-config --exists webkit2gtk-4.1 2>/dev/null; then
  echo "${D}  Desktop builds on Debian/Ubuntu need: sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev patchelf${N}"
fi
echo
echo "${B}Release signing${N}"
if [[ -s docs/release-key.fingerprint ]]; then ok "Release key published: $(cat docs/release-key.fingerprint)"
else warn "No release key yet: releases can't be signed. The maintainer runs ./scripts/keys.sh once."; fi
[[ -s src-tauri/updater.pub ]] && ok "Updater public key present" || warn "No updater key (src-tauri/updater.pub): desktop auto-updates are off until keys.sh runs"
[[ -s docs/android-cert.sha256 ]] && ok "Android certificate fingerprint published" || warn "No Android certificate fingerprint yet"
if have gh && gh auth status >/dev/null 2>&1; then
  missing=$(comm -23 <(printf '%s\n' RELEASE_GPG_PRIVATE_KEY RELEASE_GPG_PASSPHRASE TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS | sort) <(gh secret list --json name -q '.[].name' 2>/dev/null | sort))
  [[ -z "$missing" ]] && ok "All signing secrets are set on GitHub" || warn "Signing secrets missing on GitHub: $(echo $missing)"
fi
exit $bad
