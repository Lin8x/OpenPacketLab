# Development

The dev scripts are listed in [scripts/README.md](../scripts/README.md), and building each platform is in [building.md](building.md).

## Dev tool

`npm run opl -- <command>` (or `make <command>`) wraps the common tasks:

| Command | What it does |
| --- | --- |
| `doctor` | Checks Node, Rust, Docker, WebKitGTK and the GitHub CLI |
| `check` | Type check, tests, web build, `cargo fmt` and `clippy` (`--fast` for just types and tests) |
| `test [pattern]` | Runs the engine and CLI tests |
| `it` | Starts S3, WebDAV, SFTP and FTP servers in Docker and tests every backup destination against them |
| `size` | Reports the web bundle size |
| `bundle` | Builds desktop installers for your machine |
| `docker run` / `docker stop` | Builds and runs the container on port 8080 |
| `version <x.y.z\|patch\|minor\|major>` | Sets the version everywhere it appears |
| `release <x.y.z\|patch\|minor\|major>` | Runs the checks, bumps the version, dates the changelog, commits, tags and pushes |
| `notes <version>` | Prints the release notes CI uses |
| `manifests <version> --assets <dir>` | Renders the package manager manifests from release files |
| `lab <file.opl>` | Validates a project file |
| `clean` | Removes build output |

## Releasing

1. Add your changes under `## [Unreleased]` in [CHANGELOG.md](../CHANGELOG.md).
2. Release, one of three ways:
   - `./scripts/release.sh` on main: pulls, runs the checks, bumps the version, dates the changelog, tags
     (signed when git has a signing key) and pushes. Add `patch`, `minor`, `major` or an exact version to choose.
   - `./scripts/release.sh --ci`, or Actions > **Start release** > Run workflow: GitHub Actions does it all,
     nothing builds on your computer. The tag is unsigned.
   - Commit a new version in `package.json` to main (`./scripts/version.sh 0.2.0`): the
     [Start release workflow](../.github/workflows/start-release.yml) tags it once CI passes.
3. The [Release workflow](../.github/workflows/release.yml) builds every platform, signs `SHA256SUMS`, the
   images and the APK, publishes the release, and updates the package manifests and update feeds.
   One platform failing (or GitHub having no macOS runner free) doesn't hold back the rest: the release is
   published with whatever built, the notes list what's missing, and **Re-run failed jobs** on that run adds
   the missing files to the same release later.

Signing keys live only in GitHub secrets. `./scripts/keys.sh` creates them and prints what to store
where. Each optional secret turns on one more channel or signature:

| Secret | Enables |
| --- | --- |
| `RELEASE_GPG_PRIVATE_KEY`, `RELEASE_GPG_PASSPHRASE` | The signed `SHA256SUMS.asc` |
| `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Signed in-app desktop updates |
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` | The release-signed APK |
| `HOMEBREW_TAP_TOKEN` | Pushing the cask to [Lin8x/homebrew-tap](https://github.com/Lin8x/homebrew-tap) |
| `WINGET_TOKEN`, `CHOCO_API_KEY`, `AUR_SSH_KEY` | winget, Chocolatey and the AUR |
| `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | macOS signing and notarization |
| `IOS_CERTIFICATE_P12`, `IOS_CERTIFICATE_PASSWORD`, `IOS_PROVISIONING_PROFILE`, `APP_STORE_CONNECT_*` | A signed `.ipa` and TestFlight uploads |

## Cloud sign-in (Google Drive, OneDrive, Dropbox)

These services need an OAuth app. Register one with each provider and either build with
`VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_CLIENT_SECRET`, `VITE_ONEDRIVE_CLIENT_ID` and
`VITE_DROPBOX_CLIENT_ID` set (for example as repository variables in the release workflow), or
let users paste their own client ID under *Advanced* in the destination. The desktop app
signs in through the system browser with the redirect `http://localhost:53682/`; the web build
uses `<your site>/oauth.html`. Credentials are stored in a file only your user can read (desktop)
or in the browser's local storage (web).

## Project layout

```
src/engine/        simulator: scheduler, frames, devices, protocols, project format
src/engine/cli/    IOS-style command parser, commands, show output, PC prompt
src/backup/        backup destinations, archive format, schedules and the scheduler
src/sync/          offline-first sync: clock, operations, outbox and the server client
src/update/        in-app updates for every install type
src/ui/            Svelte interface (canvas, inspector, device windows, sheets)
src-tauri/         desktop and mobile shell (Rust, Tauri 2), Android and iOS projects
server/            the optional sync and web server (Rust)
tests/             engine, CLI, sync, backup and browser tests
packaging/         package manager, NAS and store templates
scripts/           dev scripts and the opl dev tool
```
