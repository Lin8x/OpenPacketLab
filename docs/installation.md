# Installing OpenPacketLab

Every download comes from the [latest release](https://github.com/Lin8x/OpenPacketLab/releases/latest)
and has the same name in every release, so the links below always get the newest version.
Each file is listed in `SHA256SUMS`, which is signed with the release key: see
[verify.md](verify.md) to check a download.

| Platform | Get it | Updates |
| --- | --- | --- |
| Web | Open the hosted app, or your own server | Reloads with the new version |
| Docker | `docker compose up -d` with [compose.yaml](../compose.yaml) | From the app (opt-in), or `docker compose pull` |
| macOS 10.15+ | `OpenPacketLab-macOS.dmg` or Homebrew | In the app, or `brew upgrade` |
| Windows 10+ | `…-setup.exe`, `.msi`, portable zip, Scoop (winget and Chocolatey coming soon) | In the app, or the package manager |
| Linux | AppImage, .deb, .rpm, tarball (Flathub, Snap and AUR coming soon) | In the app, or the package manager |
| Android 7+ | `OpenPacketLab.apk`, Obtainium, F-Droid | In the app |
| iPhone and iPad (iOS 14+) | AltStore / SideStore, the `.ipa`, or build in Xcode | In AltStore / SideStore |

## Web and PWA

Open the app in any current browser. To install it, use **Install app** in Chrome and Edge, or
**Share > Add to Home Screen** in Safari on iPhone and iPad. It then works offline and updates in
the background; a banner offers to reload when a new version is ready.

## Docker, Compose and Portainer

```sh
curl -fsSLO https://raw.githubusercontent.com/Lin8x/OpenPacketLab/main/compose.yaml
docker compose up -d     # then open http://localhost:8080
```

Or without Compose:

```sh
docker run -d --name openpacketlab -p 8080:8080 -v openpacketlab-data:/data \
  --read-only --tmpfs /tmp --cap-drop ALL --restart unless-stopped ghcr.io/lin8x/openpacketlab:latest
```

- **Portainer:** *Stacks > Add stack > Repository*, URL `https://github.com/Lin8x/OpenPacketLab`,
  compose path `compose.yaml`. Or add [packaging/portainer/templates.json](../packaging/portainer/templates.json)
  as an App Templates URL.
- **Unraid:** [packaging/unraid/openpacketlab.xml](../packaging/unraid/openpacketlab.xml).
- **TrueNAS SCALE:** [packaging/truenas](../packaging/truenas/README.md).
- **CasaOS:** [packaging/casaos/docker-compose.yml](../packaging/casaos/docker-compose.yml).

The image runs on amd64, arm64, armv7, armv6, 386, ppc64le and s390x. Settings, HTTPS and single
sign-on: [self-hosting.md](self-hosting.md).

## macOS

Download `OpenPacketLab-macOS.dmg` (Apple silicon and Intel), open it and drag the app to
Applications. Or:

```sh
brew tap lin8x/openpacketlab https://github.com/Lin8x/OpenPacketLab
brew install --cask openpacketlab
```

Until the app is notarized, macOS may say it can't check the app. Open **System Settings >
Privacy & Security** and click **Open Anyway**, or run
`xattr -dr com.apple.quarantine /Applications/OpenPacketLab.app`.

## Windows

- `OpenPacketLab-Windows-x64-setup.exe` (or `-arm64-setup.exe`): installs for your user, no admin
  rights needed.
- `OpenPacketLab-Windows-x64.msi`: for IT departments and Group Policy.
- `OpenPacketLab-Windows-x64-portable.zip` (or arm64): unzip anywhere, nothing is installed.
- Scoop: `scoop bucket add openpacketlab https://github.com/Lin8x/OpenPacketLab`, then `scoop install openpacketlab`.
- winget (`winget install Lin8x.OpenPacketLab`) and Chocolatey (`choco install openpacketlab`): coming soon.
- Or in PowerShell, verified and per user:
  `irm https://github.com/Lin8x/OpenPacketLab/releases/latest/download/install.ps1 | iex`

The installers aren't code-signed yet, so SmartScreen may warn. Click **More info > Run anyway**.

## Linux

The quickest way, verified and per user (no sudo):

```sh
curl -fsSL https://github.com/Lin8x/OpenPacketLab/releases/latest/download/install.sh | sh
```

It installs the tarball when WebKitGTK 4.1 is present, or the AppImage otherwise, adds a menu
entry and the `.opl` file type. `install.sh --uninstall` removes it.

| Format | Files |
| --- | --- |
| AppImage | `OpenPacketLab-Linux-x86_64.AppImage`, `…-aarch64.AppImage` |
| Debian, Ubuntu | `OpenPacketLab-Linux-x86_64.deb` (`sudo apt install ./…deb`) |
| Fedora, openSUSE | `OpenPacketLab-Linux-x86_64.rpm` (`sudo dnf install ./…rpm`) |
| Any | `OpenPacketLab-Linux-x86_64.tar.gz` |
| Arch | `yay -S openpacketlab-bin` |
| Flatpak, Snap | coming soon; manifests in [packaging/templates](../packaging/templates) |

## Android

- **Obtainium** (recommended for updates without a store): add
  `https://github.com/Lin8x/OpenPacketLab`, or open
  `obtainium://add/https://github.com/Lin8x/OpenPacketLab` on the phone.
- **Direct:** download `OpenPacketLab.apk` and open it. Allow installing from your browser when
  Android asks. The app then updates itself.
- **F-Droid:** once the app is accepted there ([metadata](../packaging/templates/fdroid)).

Check the signing certificate against the fingerprint in [verify.md](verify.md).

## iPhone and iPad

There's no App Store listing yet (TestFlight and the App Store are coming once there's an Apple
Developer account).

- **AltStore or SideStore:** add the source
  `https://raw.githubusercontent.com/Lin8x/OpenPacketLab/main/packaging/altstore/source.json`.
  They install the app with your Apple ID and keep it updated and re-signed. In the EU, AltStore PAL
  can't add third-party sources that aren't notarized, so use the classic AltStore or SideStore.
- **Build it yourself:** download `OpenPacketLab-iOS-Xcode.zip`, open it in Xcode, pick your team
  and press Run. Step by step: [BUILD-iOS.md](BUILD-iOS.md).
- `OpenPacketLab-iOS.ipa` is unsigned, for Sideloadly and similar tools.
