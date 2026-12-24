#!/usr/bin/env bash
# Builds the iOS app on macOS (a Mac or the GitHub macOS runner). No signing needed.
#
#   ./scripts/ios.sh ipa          release/OpenPacketLab-iOS.ipa, unsigned, for AltStore / SideStore
#                                 (they sign it with your Apple ID when installing)
#   ./scripts/ios.sh xcode        release/OpenPacketLab-iOS-Xcode.zip: the Xcode project with the
#                                 app's Rust code prebuilt, so it builds with Xcode alone
#   ./scripts/ios.sh check-xcode  unzips the Xcode zip and builds it with signing disabled
#
# With APPLE_TEAM_ID and an installed distribution certificate/profile it can also sign
# (see .github/workflows/release.yml, which uploads to TestFlight when those secrets exist).
source "$(dirname "$0")/_lib.sh"
[[ "$(uname)" == Darwin ]] || die "iOS builds need macOS with Xcode (or the GitHub macOS runner)."
have xcodebuild || die "Install Xcode from the App Store."
cmd="${1:-ipa}"
out="$ROOT/release"; mkdir -p "$out"
apple="$ROOT/src-tauri/gen/apple"
v="$(version)"
build_no="$(node -p "const [a,b,c]=require('./package.json').version.split('-')[0].split('.').map(Number); a*1000000+b*1000+c")"

prepare() {
  need_deps
  have xcodegen || run brew install xcodegen
  rustup target add aarch64-apple-ios aarch64-apple-ios-sim >/dev/null
  [[ -d "$apple" ]] || run npx tauri ios init --ci
  run npm run build
  # The app's Rust code (with the web UI and the Swift plugins) as static libraries for devices and
  # the simulator, so Xcode doesn't need Rust, Node or the Tauri CLI.
  for t in aarch64-apple-ios aarch64-apple-ios-sim; do
    (cd src-tauri && run cargo build --release --lib --features tauri/custom-protocol --target "$t")
  done
  for cfg in debug release; do
    mkdir -p "$apple/Externals/arm64/$cfg" "$apple/Externals/arm64-sim/$cfg"
    cp src-tauri/target/aarch64-apple-ios/release/libopenpacketlab_lib.a "$apple/Externals/arm64/$cfg/libapp.a"
    cp src-tauri/target/aarch64-apple-ios-sim/release/libopenpacketlab_lib.a "$apple/Externals/arm64-sim/$cfg/libapp.a"
  done
  # The app icon in light, dark and tinted, and the alternates Settings offers.
  rm -rf "$apple/Assets.xcassets/AppIcon.appiconset"
  cp -R src-tauri/ios-icons/*.appiconset "$apple/Assets.xcassets/"
  node scripts/ios-project.mjs "$apple" "$v" "$build_no"
  (cd "$apple" && run xcodegen generate --quiet)
  # Background refresh, links the app opens, and the version.
  local plist; plist="$(find "$apple" -name Info.plist -path '*_iOS*' -not -path '*/build/*' | head -1)"
  pb() { /usr/libexec/PlistBuddy -c "$1" "$plist" 2>/dev/null || true; }
  pb "Delete :BGTaskSchedulerPermittedIdentifiers"; pb "Add :BGTaskSchedulerPermittedIdentifiers array"
  pb "Add :BGTaskSchedulerPermittedIdentifiers:0 string io.github.lin8x.openpacketlab.refresh"
  pb "Delete :UIBackgroundModes"; pb "Add :UIBackgroundModes array"; pb "Add :UIBackgroundModes:0 string fetch"
  pb "Delete :LSApplicationQueriesSchemes"; pb "Add :LSApplicationQueriesSchemes array"
  local i=0; for s in sidestore altstore itms-apps itms-beta; do pb "Add :LSApplicationQueriesSchemes:$i string $s"; i=$((i+1)); done
  pb "Set :CFBundleShortVersionString ${v%%-*}"; pb "Set :CFBundleVersion $build_no"
  pb "Set :ITSAppUsesNonExemptEncryption false" ; pb "Add :ITSAppUsesNonExemptEncryption bool false"
  echo "--- $(basename "$plist")"; plutil -p "$plist" | head -60
}

project() { ls -d "$1"/*.xcodeproj | head -1; }

case "$cmd" in
  ipa)
    prepare
    proj="$(project "$apple")"
    run xcodebuild -project "$proj" -scheme "$(xcodebuild -list -project "$proj" | awk '/Schemes:/{getline; print $1; exit}')" \
      -configuration release -sdk iphoneos -destination generic/platform=iOS -derivedDataPath "$ROOT/build/ios" \
      CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build -quiet
    app="$(find "$ROOT/build/ios/Build/Products" -name '*.app' -path '*iphoneos*' | head -1)"
    [[ -n "$app" ]] || die "No .app was built"
    # Every icon Settings offers has to be in the app, or switching to it fails.
    for i in src-tauri/ios-icons/AppIcon-*.appiconset; do
      n="$(basename "$i" .appiconset)"
      /usr/libexec/PlistBuddy -c "Print :CFBundleIcons:CFBundleAlternateIcons:$n" "$app/Info.plist" >/dev/null || die "The app has no $n icon"
    done
    rm -rf "$ROOT/build/ipa" && mkdir -p "$ROOT/build/ipa/Payload"
    cp -R "$app" "$ROOT/build/ipa/Payload/"
    (cd "$ROOT/build/ipa" && rm -f "$out/OpenPacketLab-iOS.ipa" && zip -qry -9 "$out/OpenPacketLab-iOS.ipa" Payload)
    ok "release/OpenPacketLab-iOS.ipa ($(du -h "$out/OpenPacketLab-iOS.ipa" | cut -f1))"
    ;;
  xcode)
    [[ -f "$apple/Externals/arm64/release/libapp.a" ]] || prepare
    stage="$ROOT/build/OpenPacketLab-iOS-Xcode"
    rm -rf "$stage" && mkdir -p "$stage"
    rsync -a --exclude build --exclude DerivedData --exclude '*.xcuserstate' --exclude xcuserdata "$apple/" "$stage/"
    cp docs/BUILD-iOS.md "$stage/BUILD-iOS.md"
    cp LICENSE "$stage/LICENSE"
    (cd "$ROOT/build" && rm -f "$out/OpenPacketLab-iOS-Xcode.zip" && zip -qry -9 "$out/OpenPacketLab-iOS-Xcode.zip" OpenPacketLab-iOS-Xcode)
    ok "release/OpenPacketLab-iOS-Xcode.zip ($(du -h "$out/OpenPacketLab-iOS-Xcode.zip" | cut -f1))"
    ;;
  check-xcode)
    tmp="$(mktemp -d)"
    unzip -q "$out/OpenPacketLab-iOS-Xcode.zip" -d "$tmp"
    proj="$(project "$tmp/OpenPacketLab-iOS-Xcode")"
    sch="$(xcodebuild -list -project "$proj" | awk '/Schemes:/{getline; print $1; exit}')"
    for sdk in iphoneos iphonesimulator; do
      run xcodebuild -project "$proj" -scheme "$sch" -configuration debug -sdk "$sdk" \
        -derivedDataPath "$tmp/dd-$sdk" CODE_SIGNING_ALLOWED=NO build -quiet
      ok "The Xcode zip builds for $sdk with signing disabled"
    done
    rm -rf "$tmp"
    ;;
  testflight)
    # Signs with an Apple distribution certificate and uploads to App Store Connect / TestFlight.
    # Needs IOS_CERTIFICATE_P12 (base64), IOS_CERTIFICATE_PASSWORD, IOS_PROVISIONING_PROFILE
    # (base64), APPLE_TEAM_ID, ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY (the .p8 contents).
    [[ -f "$apple/Externals/arm64/release/libapp.a" ]] || prepare
    kc="$RUNNER_TEMP/opl.keychain-db"; kp="$(openssl rand -hex 16)"
    security create-keychain -p "$kp" "$kc"; security set-keychain-settings -lut 3600 "$kc"; security unlock-keychain -p "$kp" "$kc"
    printf '%s' "$IOS_CERTIFICATE_P12" | base64 -d > "$RUNNER_TEMP/cert.p12"
    security import "$RUNNER_TEMP/cert.p12" -P "$IOS_CERTIFICATE_PASSWORD" -A -t cert -f pkcs12 -k "$kc"
    security list-keychains -d user -s "$kc" $(security list-keychains -d user | tr -d '"')
    mkdir -p "$HOME/Library/MobileDevice/Provisioning Profiles"
    printf '%s' "$IOS_PROVISIONING_PROFILE" | base64 -d > "$HOME/Library/MobileDevice/Provisioning Profiles/openpacketlab.mobileprovision"
    sed -i '' "s/^DEVELOPMENT_TEAM =.*/DEVELOPMENT_TEAM = $APPLE_TEAM_ID/" "$apple/Signing.xcconfig"
    proj="$(project "$apple")"; sch="$(xcodebuild -list -project "$proj" | awk '/Schemes:/{getline; print $1; exit}')"
    run xcodebuild -project "$proj" -scheme "$sch" -configuration release -sdk iphoneos -archivePath "$ROOT/build/OpenPacketLab.xcarchive" \
      -allowProvisioningUpdates archive -quiet
    cat > "$ROOT/build/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>teamID</key><string>$APPLE_TEAM_ID</string>
  <key>uploadSymbols</key><false/>
</dict></plist>
PLIST
    run xcodebuild -exportArchive -archivePath "$ROOT/build/OpenPacketLab.xcarchive" -exportOptionsPlist "$ROOT/build/ExportOptions.plist" -exportPath "$ROOT/build/signed"
    mkdir -p "$HOME/.appstoreconnect/private_keys"; printf '%s' "$ASC_KEY" > "$HOME/.appstoreconnect/private_keys/AuthKey_$ASC_KEY_ID.p8"
    run xcrun altool --upload-app -t ios -f "$(ls "$ROOT"/build/signed/*.ipa | head -1)" --apiKey "$ASC_KEY_ID" --apiIssuer "$ASC_ISSUER_ID"
    git checkout -- "$apple/Signing.xcconfig" 2>/dev/null || sed -i '' "s/^DEVELOPMENT_TEAM =.*/DEVELOPMENT_TEAM =/" "$apple/Signing.xcconfig"
    security delete-keychain "$kc"; rm -f "$RUNNER_TEMP/cert.p12" "$HOME/.appstoreconnect/private_keys/AuthKey_$ASC_KEY_ID.p8"
    ok "Uploaded to App Store Connect. It appears in TestFlight after Apple processes it."
    ;;
  *) die "Usage: ios.sh ipa|xcode|check-xcode|testflight" ;;
esac
