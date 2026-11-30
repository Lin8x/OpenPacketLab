#!/usr/bin/env bash
# Builds release/OpenPacketLab.apk: one APK for phones, tablets, Chromebooks and emulators
# (arm64, armv7, x86_64). Needs the Android SDK and NDK (Android Studio installs both; set
# ANDROID_HOME and NDK_HOME) and Java 17+.
#
# Signing: set ANDROID_KEYSTORE_PATH and ANDROID_KEYSTORE_PASSWORD (scripts/keys.sh made the
# keystore). Without them the APK is signed with a local debug key, which is fine for testing but
# can't update an official install.
source "$(dirname "$0")/_lib.sh"
need_deps
[[ -n "${ANDROID_HOME:-}" ]] || die "Set ANDROID_HOME to your Android SDK (Android Studio > Settings > Android SDK)."
[[ -n "${NDK_HOME:-}" ]] || NDK_HOME="$(ls -d "$ANDROID_HOME"/ndk/* 2>/dev/null | sort -V | tail -1)"; export NDK_HOME
[[ -d "${NDK_HOME:-}" ]] || die "Install the Android NDK (SDK Manager > SDK Tools > NDK) or set NDK_HOME."
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android >/dev/null
mkdir -p release
run npx tauri android build --apk --target aarch64 armv7 x86_64
apk="$(find src-tauri/gen/android/app/build/outputs/apk -name '*-release*.apk' | head -1)"
[[ -n "$apk" ]] || die "No APK was built"
if [[ -z "${ANDROID_KEYSTORE_PATH:-}" ]]; then
  warn "No release keystore: signing with a debug key for testing."
  bt="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"
  ks="$HOME/.android/debug.keystore"
  [[ -f "$ks" ]] || keytool -genkeypair -keystore "$ks" -storepass android -alias androiddebugkey -keypass android -keyalg RSA -validity 10000 -dname "CN=Android Debug" >/dev/null
  "$bt/apksigner" sign --ks "$ks" --ks-pass pass:android --out release/OpenPacketLab.apk "$apk"
else
  cp "$apk" release/OpenPacketLab.apk
fi
ok "release/OpenPacketLab.apk ($(du -h release/OpenPacketLab.apk | cut -f1))"
