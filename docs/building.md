# Building from source

## What you need

- Node.js 20+ and npm.
- For the desktop app: Rust (stable) and the
  [Tauri prerequisites](https://tauri.app/start/prerequisites/) (on Debian/Ubuntu:
  `sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev patchelf`).
- Android: JDK 17+, the Android SDK and NDK (`ANDROID_HOME`, `NDK_HOME`).
- iOS: a Mac with Xcode 16+ and `brew install xcodegen`.
- Docker, for the container image and the backup integration tests.

`./scripts/doctor.sh` checks all of this, and whether release signing is set up.

## Common tasks

```sh
./scripts/setup.sh                 # install dependencies
./scripts/dev.sh                   # desktop app with hot reload (web | server | android | ios)
./scripts/test.sh                  # unit tests;  ./scripts/test.sh all  for everything this machine can run
./scripts/lint.sh                  # types, rustfmt, clippy, shell, JSON and YAML
./scripts/format.sh                # rustfmt both crates
./scripts/build.sh <target>        # see below
./scripts/clean.sh                 # remove build output
```

| `build.sh` target | Output |
| --- | --- |
| `web` | `dist/`, the static web app |
| `app` | desktop installers for this machine in `src-tauri/target/release/bundle/` |
| `deb` `rpm` `appimage` `dmg` `msi` `nsis` | one installer type |
| `release` | the release files for this machine with their final names, in `release/` |
| `server` | `server/target/release/openpacketlab-server` |
| `docker` | the image `openpacketlab:local` |
| `android` | `release/OpenPacketLab.apk` (signed with a debug key unless the release keystore is set) |
| `ios` | `release/OpenPacketLab-iOS.ipa`, unsigned |
| `ios-xcode` | `release/OpenPacketLab-iOS-Xcode.zip`, see [BUILD-iOS.md](BUILD-iOS.md) |

## Layout

```
src/engine/        the simulator: devices, protocols, the project format
src/ui/            the Svelte interface
src/sync/          sync: hybrid clocks, operations, merge, outbox, server client
src/backup/        backup destinations, schedules, the backup file format
src/update/        in-app updates, migrations, rollback
src-tauri/         desktop and mobile shell (Rust, Tauri 2); plugins/opl-native for Android and iOS
server/            the sync server and web host (Rust, axum, SQLite)
packaging/         package manager templates, AltStore source, NAS templates
scripts/           dev and release scripts
tests/             unit tests (Vitest), browser tests (tests/e2e), installer tests
```

## Releasing

1. Once: the maintainer runs `./scripts/keys.sh` to create the release, updater and Android keys,
   store them as GitHub secrets and publish the public parts.
2. Add your changes under `## [Unreleased]` in [CHANGELOG.md](../CHANGELOG.md).
3. `./scripts/release.sh patch` (or `minor`, `major`, `x.y.z`, or `x.y.z-beta.1` for the beta
   channel). It runs the checks, bumps the version, dates the changelog, makes a signed tag and
   pushes it. `./scripts/release.sh --ci` (or Actions > Start release) does the same in GitHub
   Actions instead, and committing a new version in `package.json` to main also starts a release.
4. The [Release workflow](../.github/workflows/release.yml) builds every platform, signs
   `SHA256SUMS`, signs and attests everything, publishes the release, the image and the
   package manifests.
