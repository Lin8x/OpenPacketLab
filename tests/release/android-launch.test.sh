#!/usr/bin/env bash
# Installs an APK on a running emulator or device, opens it, and fails if the app crashes or
# exits within 30 seconds. Usage: tests/release/android-launch.test.sh release/OpenPacketLab.apk
set -uo pipefail
apk="${1:?usage: $0 path/to/app.apk}"
pkg=io.github.lin8x.openpacketlab
adb install -r "$apk" || exit 1
adb logcat -c
adb shell am start -W -n "$pkg/.MainActivity"
sleep 30
adb logcat -d > android-launch-logcat.txt
if ! adb shell pidof "$pkg" >/dev/null || grep -q "FATAL EXCEPTION" android-launch-logcat.txt; then
  echo "::error::OpenPacketLab did not stay open on Android"
  grep -A40 -E "FATAL EXCEPTION|F DEBUG|panicked" android-launch-logcat.txt | head -120
  exit 1
fi
echo "OpenPacketLab is running (pid $(adb shell pidof "$pkg"))"
