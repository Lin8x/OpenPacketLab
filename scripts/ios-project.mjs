#!/usr/bin/env node
// Adjusts the Xcode project Tauri generates (src-tauri/gen/apple/project.yml, for XcodeGen) so it
// builds with Xcode alone and anyone can sign it with their own team:
//   - uses the prebuilt Rust libraries in Externals/arm64 (devices) and Externals/arm64-sim
//     (Apple silicon simulators) instead of running the Tauri CLI as a build step
//   - takes the team and bundle ID from Signing.xcconfig, with no team set
// Usage: node scripts/ios-project.mjs <gen/apple dir> <version> <build number>
import fs from "node:fs";
import path from "node:path";

const [dir, version, build] = process.argv.slice(2);
const file = path.join(dir, "project.yml");
let lines = fs.readFileSync(file, "utf8").split("\n");
const indent = (l) => l.length - l.trimStart().length;

// 1. Drop the "Build Rust Code" pre-build script.
for (let i = 0; i < lines.length; i++) {
  if (lines[i].trim() === "preBuildScripts:") {
    const base = indent(lines[i]);
    let j = i + 1;
    while (j < lines.length && (lines[j].trim() === "" || indent(lines[j]) > base || lines[j].trimStart().startsWith("- "))) j++;
    lines.splice(i, j - i);
    i--;
  }
}

// 2. Signing comes from Signing.xcconfig; remove the team and bundle ID the template sets.
lines = lines.filter((l) => !/^\s*(DEVELOPMENT_TEAM|PRODUCT_BUNDLE_IDENTIFIER|CODE_SIGN_IDENTITY|PROVISIONING_PROFILE_SPECIFIER)\s*:/.test(l));
lines = lines.filter((l) => !/^\s*ASSETCATALOG_COMPILER_APPICON_NAME\s*:/.test(l));
lines = lines.filter((l) => !/^\s*bundleIdPrefix\s*:/.test(l));

// 3. Replace the template's per-arch library paths (they point simulator builds at the device
//    library, since both are arm64) with per-SDK ones.
lines = lines.filter((l) => !/^\s*LIBRARY_SEARCH_PATHS(\[[^\]]*\])*\s*:/.test(l));

// 4. Device and simulator libraries live in different folders; add the settings to every target
//    "base:" settings block, and the xcconfig to the iOS app target.
const out = [];
for (let i = 0; i < lines.length; i++) {
  out.push(lines[i]);
  if (lines[i].trim() === "base:") {
    const pad = " ".repeat(indent(lines[i]) + 2);
    out.push(`${pad}LIBRARY_SEARCH_PATHS[sdk=iphoneos*][arch=arm64]: $(inherited) $(PROJECT_DIR)/Externals/arm64/$(CONFIGURATION) $(SDKROOT)/usr/lib/swift $(DEVELOPER_DIR)/Toolchains/XcodeDefault.xctoolchain/usr/lib/swift/$(PLATFORM_NAME) $(DEVELOPER_DIR)/Toolchains/XcodeDefault.xctoolchain/usr/lib/swift-5.0/$(PLATFORM_NAME)`);
    out.push(`${pad}LIBRARY_SEARCH_PATHS[sdk=iphonesimulator*][arch=arm64]: $(inherited) $(PROJECT_DIR)/Externals/arm64-sim/$(CONFIGURATION) $(SDKROOT)/usr/lib/swift $(DEVELOPER_DIR)/Toolchains/XcodeDefault.xctoolchain/usr/lib/swift/$(PLATFORM_NAME) $(DEVELOPER_DIR)/Toolchains/XcodeDefault.xctoolchain/usr/lib/swift-5.0/$(PLATFORM_NAME)`);
    out.push(`${pad}EXCLUDED_ARCHS[sdk=iphonesimulator*]: x86_64`);
    out.push(`${pad}ASSETCATALOG_COMPILER_APPICON_NAME: AppIcon`);
    out.push(`${pad}ASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS: "YES"`);
    out.push(`${pad}MARKETING_VERSION: "${version.split("-")[0]}"`);
    out.push(`${pad}CURRENT_PROJECT_VERSION: "${build}"`);
  }
}
let text = out.join("\n");
// Attach Signing.xcconfig to each target that declares a platform of iOS.
text = text.replace(/^(\s+)platform: iOS\s*$/gm, (m, pad) => `${m}\n${pad}configFiles:\n${pad}  debug: Signing.xcconfig\n${pad}  release: Signing.xcconfig`);
fs.writeFileSync(file, text);

fs.writeFileSync(
  path.join(dir, "Signing.xcconfig"),
  `// Signing for your own build. See BUILD-iOS.md.
//
// Your Apple Developer Team ID (Xcode > Settings > Accounts, or pick a Team in the target's
// Signing & Capabilities tab, which fills this in for you). A free Apple ID works too.
DEVELOPMENT_TEAM =

// Added to the bundle ID so your build doesn't clash with the official app. Bundle IDs are unique
// across Apple, so a free account needs one, for example: BUNDLE_ID_SUFFIX = .yourname
BUNDLE_ID_SUFFIX =

PRODUCT_BUNDLE_IDENTIFIER = io.github.lin8x.openpacketlab$(BUNDLE_ID_SUFFIX)
CODE_SIGN_STYLE = Automatic
`,
);
console.log(`✓ ${file} uses the prebuilt libraries and Signing.xcconfig`);
