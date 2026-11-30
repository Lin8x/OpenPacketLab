# Updating

OpenPacketLab checks for updates once a day (at a random minute, so not everyone asks at once)
and updates the way you installed it. The check asks GitHub for the release metadata and sends
nothing about you. Settings live in **Settings > About and updates**:

- **Check automatically:** daily, weekly or never.
- **When an update is found:** tell me, or download it and ask before installing.
- **Channel:** stable, or beta (pre-releases).
- **Update now**, **reinstall the previous version**, release notes, and a check that this copy of
  the app is an official build.

Before every update the app saves a backup of your labs and settings. If the new version can't
read your data, it restores that backup and tells you.

| How you installed | What "Update now" does |
| --- | --- |
| macOS .dmg, Windows installer or .msi, AppImage, .deb, .rpm | Downloads the update, checks its signature and SHA256SUMS, installs and restarts |
| Windows portable zip, Linux tarball | Replaces the program files in place (the old ones are kept until the next start) |
| Homebrew, Scoop, Chocolatey, apt/dnf/zypper repositories | Runs the package manager's update command and shows its output |
| Flatpak | Updates through the Flatpak portal |
| Snap, AUR, Nix | Opens the store or a terminal with the command to run |
| Android APK | Downloads `OpenPacketLab.apk`, checks it, and hands it to Android to install |
| F-Droid, Obtainium | Opens that app on OpenPacketLab |
| AltStore, SideStore, TestFlight, App Store | Opens that app on OpenPacketLab |
| Web and PWA | Loads the new version in the background and asks you to reload |
| Docker | Shows `docker compose pull && docker compose up -d`, or updates the container itself (below) |

## Docker

The server checks for new releases every six hours (`OPL_UPDATE=notify`, the default).
`OPL_UPDATE=off` turns the check off. To update from the app, set `OPL_UPDATE=auto`, mount the
Docker socket and add its group (see [compose.yaml](../compose.yaml)); an admin then sees
**Update now**, which starts a one-shot Watchtower container that pulls the new image and
recreates OpenPacketLab with the same settings and data. Your data is in the `/data` volume and
survives updates.

## By hand

Download the new file from the [latest release](https://github.com/Lin8x/OpenPacketLab/releases/latest)
and install it over the old one, or run the installer script again. Your labs and settings stay.
