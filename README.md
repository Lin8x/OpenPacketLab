<p align="center">
  <img src="docs/images/banner.svg" width="720" alt="OpenPacketLab: build networks, watch every packet">
</p>

<p align="center">
  A free, open-source network simulator for learning and teaching networking.<br>
  No account. No sign-in. Your projects stay on your devices.
</p>

<p align="center">
  <a href="https://github.com/Lin8x/OpenPacketLab/actions/workflows/ci.yml"><img src="https://github.com/Lin8x/OpenPacketLab/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/Lin8x/OpenPacketLab/releases/latest"><img src="https://img.shields.io/github/v/release/Lin8x/OpenPacketLab?display_name=tag" alt="Release"></a>
  <a href="https://github.com/Lin8x/OpenPacketLab/pkgs/container/openpacketlab"><img src="https://img.shields.io/badge/docker-ghcr.io-2496ED?logo=docker&logoColor=white" alt="Docker image"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License"></a>
  <img src="https://img.shields.io/badge/platforms-web%20%7C%20docker%20%7C%20macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Android%20%7C%20iOS-555" alt="Platforms">
</p>

<p align="center">
  <a href="https://github.com/Lin8x/OpenPacketLab/releases/latest/download/OpenPacketLab-macOS.dmg"><img src="https://img.shields.io/badge/macOS-Download-000?style=for-the-badge&logo=apple" alt="Download for macOS"></a>
  <a href="https://github.com/Lin8x/OpenPacketLab/releases/latest/download/OpenPacketLab-Windows-x64-setup.exe"><img src="https://img.shields.io/badge/Windows-Download-0078D4?style=for-the-badge&logo=windows" alt="Download for Windows"></a>
  <a href="docs/installation.md#linux"><img src="https://img.shields.io/badge/Linux-Install-FCC624?style=for-the-badge&logo=linux&logoColor=000" alt="Install on Linux"></a>
  <a href="https://github.com/Lin8x/OpenPacketLab/releases/latest/download/OpenPacketLab.apk"><img src="https://img.shields.io/badge/Android-APK-3DDC84?style=for-the-badge&logo=android&logoColor=fff" alt="Download for Android"></a>
  <a href="#iphone-and-ipad"><img src="https://img.shields.io/badge/iOS-AltStore-0D96F6?style=for-the-badge&logo=apple" alt="Install on iPhone and iPad"></a>
  <a href="#docker-compose-and-portainer"><img src="https://img.shields.io/badge/Docker-Run-2496ED?style=for-the-badge&logo=docker&logoColor=fff" alt="Run with Docker"></a>
</p>

<p align="center">
  <img src="docs/images/lab-light.png" width="860" alt="A lab with two LANs joined by routers, in light mode">
</p>

Build topologies with routers, switches, PCs and servers, wire them up,
configure them through an IOS-style command line or a friendly settings
panel, and watch every frame move through the network in simulation mode.
The same simulator runs in the browser, in a small desktop app, on phones and tablets, and
from a Docker container you host yourself.

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Install](#install)
- [Updating](#updating)
- [Verifying downloads](#verifying-downloads)
- [Sync and self-hosting](#sync-and-self-hosting)
- [Backups](#backups)
- [Privacy](#privacy)
- [Development](#development)
- [Contributing](#contributing)
- [License](#license)

## Features

**Devices and cabling**
- Routers (3 and 4 port models with serial WAN), access and multilayer switches, hubs, PCs, laptops, servers, printers, tablets, phones and IoT sensors
- Copper straight-through and crossover (MDI/MDI-X rules apply), fiber, serial DCE/DTE with clock rate, console (rollover), or let the automatic cable pick
- Power devices on and off, front panel view with port LEDs

**Switching**
- MAC learning, VLANs, 802.1Q trunks, dynamic trunk negotiation, native and allowed VLANs
- Spanning Tree (802.1D) with root election, port roles and states, PortFast and BPDU Guard
- Port security (sticky, maximum, violation modes), SVIs and inter-VLAN routing on multilayer switches

**Routing and services**
- Static and default routes, administrative distance, longest-prefix match
- RIPv2, OSPF (single area) and EIGRP with real metrics
- Router-on-a-stick subinterfaces, loopbacks, serial point-to-point links
- NAT (static, dynamic, PAT overload), standard and extended ACLs
- DHCP server, client and relay (`ip helper-address`), DNS, HTTP web server and browser, syslog
- ARP, ICMP (ping, traceroute), UDP and TCP, LLDP and CDP neighbors, Telnet and SSH between devices

**Command line**
- IOS-style modes, prompts and over 150 commands with abbreviations, `?` help, Tab completion, `no` forms and `do`
- `show running-config`, `show ip route`, `show ip interface brief`, `show vlan brief`, `show spanning-tree`, `show mac address-table`, `show ip ospf neighbor`, `show cdp neighbors` and many more
- Startup and running configuration, `copy run start`, `reload`, enable secrets, line passwords and VTY logins
- A PC command prompt with `ipconfig`, `ping`, `tracert`, `arp`, `nslookup`, `telnet` and `ssh`

**Simulation mode**
- Pause time and step through every event, or play at an adjustable speed
- Filter by protocol, inspect each packet layer by layer, and see why frames were dropped
- Animated envelopes on the canvas, one-click test pings (PDUs) with pass/fail status

**Import and export**
- Open Cisco Packet Tracer files (`.pkt`, `.pka`, Packet Tracer 5 and newer) directly: devices, positions, cabling, IOS running and startup configs, and PC/server IP settings come across, and an import report lists anything left out (unsupported devices such as clouds, or commands the simulator does not know yet). Packet Tracer itself is not needed. Saving back to `.pkt` is not supported.
- Export a lab as `.opl`, export every lab at once as an `.oplbundle`, and import either back on another machine. Device configs export as plain text.
- Drag a file onto the canvas to import it.

**Made to be pleasant**
- A clean interface that follows Apple's Human Interface Guidelines: light and dark mode, SF-style typography, sheets, segmented controls and the command palette (`⌘K` / `Ctrl+K`)
- Every settings change shows the equivalent IOS commands, so the GUI teaches the CLI
- Automatic local backups with restore, undo and redo, recent files, duplicate and multi-select
- Backups to as many destinations as you like, each on its own schedule (every few minutes, daily, weekly on chosen days, on save, or manual) with per-lab retention, skip-if-unchanged, catch-up after the app was closed, and a history of every run. Destinations: a local folder or drive, network shares (SMB/NFS), Amazon S3 and compatible storage (R2, B2, Wasabi, MinIO), Google Drive, OneDrive, Dropbox, WebDAV (Nextcloud, ownCloud, Box), SFTP, FTP/FTPS, any HTTP endpoint, and any of rclone's 70+ backends
- Sample labs to start from: two LANs, VLANs, services, OSPF, NAT, spanning tree
- Open file format (`.opl`, JSON), configuration export, and no telemetry

**Everywhere you are**
- Works fully offline on every platform; nothing needs an account
- Optional sync between your devices through your own server (or one someone runs for you), with changes that clashed shown to you instead of lost
- Updates from inside the app on every platform, with stable and beta channels
- Backups can be compressed and encrypted (AES-256-GCM, Argon2id), are test-restored before they're sent and read back after, and follow cron, monthly or interval schedules with GFS retention

## Screenshots

| Dark mode | Sync | Backups |
| --- | --- | --- |
| <img src="docs/images/lab-dark.png" width="280" alt="The lab in dark mode"> | <img src="docs/images/sync.png" width="280" alt="Sync settings with linked devices"> | <img src="docs/images/backups.png" width="280" alt="A backup destination with schedule and encryption"> |

All screenshots use made-up sample data.

## Install

File names stay the same in every release, so these links always get the newest version.
Full details, package managers and older systems: [docs/installation.md](docs/installation.md).

| Platform | Download | Other ways |
| --- | --- | --- |
| Web (PWA) | Open your server, then **Install app** (or **Add to Home Screen**) | |
| macOS 11+ | [OpenPacketLab-macOS.dmg](https://github.com/Lin8x/OpenPacketLab/releases/latest/download/OpenPacketLab-macOS.dmg) (universal) | `brew install --cask lin8x/tap/openpacketlab` |
| Windows 10+ | [x64 setup](https://github.com/Lin8x/OpenPacketLab/releases/latest/download/OpenPacketLab-Windows-x64-setup.exe), [arm64 setup](https://github.com/Lin8x/OpenPacketLab/releases/latest/download/OpenPacketLab-Windows-arm64-setup.exe), [.msi](https://github.com/Lin8x/OpenPacketLab/releases/latest/download/OpenPacketLab-Windows-x64.msi), [portable](https://github.com/Lin8x/OpenPacketLab/releases/latest/download/OpenPacketLab-Windows-x64-portable.zip) | `winget install Lin8x.OpenPacketLab`, `choco install openpacketlab`, Scoop |
| Linux | [AppImage](https://github.com/Lin8x/OpenPacketLab/releases/latest/download/OpenPacketLab-Linux-x86_64.AppImage), [.deb](https://github.com/Lin8x/OpenPacketLab/releases/latest/download/OpenPacketLab-Linux-x86_64.deb), [.rpm](https://github.com/Lin8x/OpenPacketLab/releases/latest/download/OpenPacketLab-Linux-x86_64.rpm), [tar.gz](https://github.com/Lin8x/OpenPacketLab/releases/latest/download/OpenPacketLab-Linux-x86_64.tar.gz) (also aarch64) | `yay -S openpacketlab-bin`, Flatpak, Snap, Nix |
| Android 7+ | [OpenPacketLab.apk](https://github.com/Lin8x/OpenPacketLab/releases/latest/download/OpenPacketLab.apk) | [Obtainium](https://github.com/ImranR98/Obtainium), F-Droid (submitted) |
| iPhone, iPad | [AltStore / SideStore source](#iphone-and-ipad) | Build in Xcode, unsigned `.ipa` |
| Docker | `docker compose up -d` | Portainer, Unraid, TrueNAS, CasaOS |

### One-line installers

They download the right file for your machine, check it against the signed checksums, install
for your user only (no sudo or admin), are safe to run again, and take `--uninstall`.

```sh
# Linux and macOS
curl -fsSL https://github.com/Lin8x/OpenPacketLab/releases/latest/download/install.sh | sh
```

```powershell
# Windows (PowerShell)
irm https://github.com/Lin8x/OpenPacketLab/releases/latest/download/install.ps1 | iex
```

### macOS

Until the app is notarized, macOS may say it can't check it. Open **System Settings > Privacy &
Security** and click **Open Anyway**, or run `xattr -dr com.apple.quarantine /Applications/OpenPacketLab.app`.

### Windows

The installers aren't code-signed yet, so SmartScreen may warn. Click **More info > Run anyway**.
The setup installs per user without admin rights; the `.msi` is for IT departments.

### Android

Download `OpenPacketLab.apk` and allow installs from your browser when Android asks, or add
`https://github.com/Lin8x/OpenPacketLab` in **Obtainium** to get updates without a store. The app
also updates itself. Check the signing certificate against
[docs/android-cert.sha256](docs/android-cert.sha256).

### iPhone and iPad

- **AltStore or SideStore** (recommended): add this source, and they install the app with your
  Apple ID and keep it updated and re-signed:
  `https://raw.githubusercontent.com/Lin8x/OpenPacketLab/main/packaging/altstore/source.json`
- **AltStore PAL** (EU): it only accepts notarized apps, so it can't add this source yet. Use the
  classic AltStore or SideStore.
- **TestFlight and the App Store:** coming soon, once there's an Apple Developer account.
- **Build it yourself:** download `OpenPacketLab-iOS-Xcode.zip`, open it in Xcode, choose your team
  and press Run. See [docs/BUILD-iOS.md](docs/BUILD-iOS.md).
- **No sideloading?** Open the web app in Safari and use **Share > Add to Home Screen**. It works
  offline like an app.

### Docker, Compose and Portainer

```sh
curl -fsSLO https://raw.githubusercontent.com/Lin8x/OpenPacketLab/main/compose.yaml
docker compose up -d     # then open http://localhost:8080
```

Or `docker run -d -p 8080:8080 -v openpacketlab-data:/data --name openpacketlab ghcr.io/lin8x/openpacketlab:latest`.
The image is about 8 MB, multi-arch (amd64, arm64, armv7, armv6, 386, ppc64le, s390x), has no
shell or package manager, runs as a non-root user on a read-only filesystem, and has a
healthcheck. Older `docker run` commands and `docker-compose.yml` still work.

**Portainer:** *Stacks > Add stack > Repository*, URL `https://github.com/Lin8x/OpenPacketLab`,
compose path `compose.yaml`, or add [packaging/portainer/templates.json](packaging/portainer/templates.json)
as an App Templates URL. Templates for [Unraid](packaging/unraid/openpacketlab.xml),
[TrueNAS SCALE](packaging/truenas/README.md) and [CasaOS](packaging/casaos/docker-compose.yml) are in
`packaging/`.

## Updating

Every version can update itself from inside the app: **Settings > About & updates**. It checks once
a day (at a random minute, so servers aren't flooded), and you choose whether it only tells you or
downloads the update and asks before installing. You can pick the **stable** or **beta** channel.

| Install | How it updates |
| --- | --- |
| Desktop download | Downloads, checks the signature, installs and restarts |
| Homebrew, winget, Scoop, Chocolatey, apt, dnf, AUR, Flatpak, Snap | Shows the right command and runs it for you where it can |
| Android APK, Obtainium | Downloads the new APK and asks Android to install it |
| F-Droid, AltStore, SideStore | Opens the store's update page |
| Web and PWA | Reloads with the new version |
| Docker | Shows the new version; with `OPL_UPDATE=auto` and the Docker socket mounted, an admin can update the container from the app |

Your labs are backed up before an update, data migrations run on first launch, and a failed
update rolls back. Details: [docs/updating.md](docs/updating.md).

## Verifying downloads

Every release has a `SHA256SUMS` file signed with the OpenPacketLab release key
(`SHA256SUMS.asc`), container images signed with cosign, and an SBOM.

```sh
./scripts/verify.sh OpenPacketLab-Linux-x86_64.AppImage   # or any release file
```

Release key: **OpenPacketLab Releases &lt;lin8x.github@gmail.com&gt;**. The fingerprint is published
with the first signed release in [docs/release-key.fingerprint](docs/release-key.fingerprint),
[SECURITY.md](SECURITY.md), the app's About screen and keys.openpgp.org; the public key is
[docs/release-key.asc](docs/release-key.asc). The app's **About & updates** screen also checks whether your copy is an official build. Step by step, including Android and cosign: [docs/verify.md](docs/verify.md).

## Sync and self-hosting

Everything works offline and without an account. If you want the same labs on all your
devices, run the small OpenPacketLab server (it's the Docker image) and sign in under
**Settings > Sync**. Changes are saved locally first, queued while you're offline and sent when
you're back. When two devices change the same thing before syncing, the newer change wins and
the other is listed so you can pick it instead. You can see and remove linked devices.

The server also serves the web app, supports single sign-on through your reverse proxy
(Authelia, Authentik, oauth2-proxy), rate-limits sign-ins, and has `/healthz`, `/readyz`,
Prometheus `/metrics`, a REST API ([OpenAPI](server/openapi.json)) and an admin CLI:

```sh
docker exec openpacketlab /openpacketlab-server user add alice --admin
```

Settings, environment variables, HTTPS proxy examples (Caddy, nginx, Traefik) and backups of the
server: [docs/self-hosting.md](docs/self-hosting.md).

## Backups

<img src="docs/images/backups.png" width="420" align="right" alt="A backup destination">

Labs are backed up locally all the time, and you can add as many destinations as you like:
a folder or drive, SMB/NFS shares, S3 and compatible storage, Google Drive, OneDrive, Dropbox,
WebDAV, SFTP, FTP/FTPS, any HTTP endpoint, or any of rclone's 70+ backends. Each has its own
schedule (presets, any interval, daily, weekly, monthly, cron or on save), retention (keep the
last N, or daily/weekly/monthly/yearly), and can compress and encrypt backups. Every backup is
test-restored before it's sent, read back after, failed runs are retried with backoff and
you're notified when they keep failing. Encrypted `.oplbackup` files open in the app with
their password. Details: [docs/backups.md](docs/backups.md).

<br clear="right">

## Privacy

No telemetry, no analytics and no account. Update checks download a public release file and send
nothing about you; you can turn them off. Crash reports are never sent automatically: **Report a
problem** opens a GitHub issue with diagnostics you can read first. Sync and backups only go
where you point them. See [docs/privacy.md](docs/privacy.md).

## Development

You need Node.js 20+ and, for the apps, Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/).
Android needs the Android SDK and NDK, iOS needs a Mac with Xcode.

```sh
./scripts/setup.sh        # install dependencies
./scripts/doctor.sh       # check your toolchain
./scripts/dev.sh          # desktop app with hot reload (web, server, android, ios also work)
./scripts/test.sh         # tests (all: also the server and browser tests)
./scripts/lint.sh         # types and lints; ./scripts/format.sh fixes formatting
./scripts/build.sh web    # or app, deb, dmg, msi, server, docker, android, ios, ios-xcode
```

All scripts are listed in [scripts/README.md](scripts/README.md), and building every platform is in
[docs/building.md](docs/building.md).

### Dev tool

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

### Releasing

1. Add your changes under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md).
2. Run `./scripts/release.sh patch` (or `minor`, `major`, or an exact version). Tags are signed when git has a signing key.
3. The [Release workflow](.github/workflows/release.yml) builds every platform, signs `SHA256SUMS`, the
   images and the APK, publishes the release, and updates the package manifests and update feeds.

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

### Cloud sign-in (Google Drive, OneDrive, Dropbox)

These services need an OAuth app. Register one with each provider and either build with
`VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_CLIENT_SECRET`, `VITE_ONEDRIVE_CLIENT_ID` and
`VITE_DROPBOX_CLIENT_ID` set (for example as repository variables in the release workflow), or
let users paste their own client ID under *Advanced* in the destination. The desktop app
signs in through the system browser with the redirect `http://localhost:53682/`; the web build
uses `<your site>/oauth.html`. Credentials are stored in a file only your user can read (desktop)
or in the browser's local storage (web).

### Project layout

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

## Contributing

Bug reports, ideas and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for how
to add commands, protocols and devices, and the [Code of Conduct](CODE_OF_CONDUCT.md). Report
security problems privately as described in [SECURITY.md](SECURITY.md).

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
OpenPacketLab is an independent project and is not affiliated with or endorsed by Cisco Systems or Apple.
