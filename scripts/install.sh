#!/usr/bin/env bash
# Installs or updates OpenPacketLab for the current user on Linux and macOS. No root needed.
#
#   curl -fsSL https://github.com/Lin8x/OpenPacketLab/releases/latest/download/install.sh | bash
#   ... | bash -s -- --version 0.2.0      install a specific version
#   ... | bash -s -- --uninstall          remove it (your labs are kept)
#
# Every download is checked against SHA256SUMS, and SHA256SUMS against the official release key
# (GPG) before anything is installed. Running it again updates the app in place.
#
# Linux:  ~/.local/share/openpacketlab, a launcher in ~/.local/bin and the app menu. Uses the small
#         tarball when the system has WebKitGTK 4.1, otherwise the self-contained AppImage.
# macOS:  ~/Applications/OpenPacketLab.app
set -euo pipefail

REPO="Lin8x/OpenPacketLab"
# Filled in by the release workflow; read from the repository when running a copy from git.
FINGERPRINT="__RELEASE_FINGERPRINT__"

version=""; uninstall=0; format=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --version) version="${2#v}"; shift 2 ;;
    --uninstall) uninstall=1; shift ;;
    --appimage) format=appimage; shift ;;
    --tarball) format=tarball; shift ;;
    -h|--help) sed -n '2,15p' "$0" 2>/dev/null | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

say() { printf '\033[1m›\033[0m %s\n' "$*"; }
ok() { printf '\033[32m✓\033[0m %s\n' "$*"; }
die() { printf '\033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "$1 is required. $2"; }

os="$(uname -s)"
arch="$(uname -m)"
case "$arch" in x86_64|amd64) arch=x86_64 ;; aarch64|arm64) arch=aarch64 ;; *) die "Unsupported CPU: $arch" ;; esac

data="${XDG_DATA_HOME:-$HOME/.local/share}"
bin="$HOME/.local/bin"
app_dir="$data/openpacketlab"
mac_app="$HOME/Applications/OpenPacketLab.app"

if (( uninstall )); then
  if [[ "$os" == Darwin ]]; then
    rm -rf "$mac_app"
  else
    rm -rf "$app_dir"
    rm -f "$bin/openpacketlab" "$data/applications/openpacketlab.desktop" "$data/icons/hicolor/256x256/apps/openpacketlab.png"
    command -v update-desktop-database >/dev/null && update-desktop-database "$data/applications" 2>/dev/null || true
  fi
  ok "OpenPacketLab removed. Your labs and settings were kept."
  exit 0
fi

need curl "Install curl with your package manager."
need gpg "Install GnuPG: 'sudo apt install gnupg', 'sudo dnf install gnupg2' or 'brew install gnupg'."

base="https://github.com/$REPO/releases/latest/download"
[[ -n "$version" ]] && base="https://github.com/$REPO/releases/download/v$version"
raw="https://raw.githubusercontent.com/$REPO/main"
proto="=https"
# Tests point these at a local server. The signature check still applies.
if [[ -n "${OPL_TEST_RELEASE_URL:-}" ]]; then base="$OPL_TEST_RELEASE_URL"; raw="$OPL_TEST_RAW_URL"; proto="=http,https"; fi
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

if [[ "$os" == Darwin ]]; then
  asset="OpenPacketLab-macOS.dmg"
elif [[ "$os" == Linux ]]; then
  if [[ -z "$format" ]]; then
    if ldconfig -p 2>/dev/null | grep -q 'libwebkit2gtk-4.1.so'; then format=tarball; else format=appimage; fi
  fi
  [[ "$format" == tarball ]] && asset="OpenPacketLab-Linux-$arch.tar.gz" || asset="OpenPacketLab-Linux-$arch.AppImage"
else
  die "This script is for Linux and macOS. On Windows run: irm https://github.com/$REPO/releases/latest/download/install.ps1 | iex"
fi

say "Downloading $asset"
curl -fSL --proto "$proto" --tlsv1.2 --progress-bar "$base/$asset" -o "$tmp/$asset"
curl -fsSL --proto "$proto" --tlsv1.2 "$base/SHA256SUMS" -o "$tmp/SHA256SUMS"
curl -fsSL --proto "$proto" --tlsv1.2 "$base/SHA256SUMS.asc" -o "$tmp/SHA256SUMS.asc"

say "Verifying"
if [[ ! "$FINGERPRINT" =~ ^[0-9A-F]{40}$ ]]; then
  FINGERPRINT="$(curl -fsSL "$raw/docs/release-key.fingerprint")"
fi
export GNUPGHOME="$tmp/gnupg"; mkdir -m 700 "$GNUPGHOME"
curl -fsSL "$raw/docs/release-key.asc" -o "$tmp/key.asc"
gpg --quiet --import "$tmp/key.asc" 2>/dev/null || die "Couldn't read the release key."
signer="$(gpg --status-fd 1 --verify "$tmp/SHA256SUMS.asc" "$tmp/SHA256SUMS" 2>/dev/null | awk '/VALIDSIG/ {print $NF; exit}')"
[[ "$signer" == "$FINGERPRINT" ]] || die "The release is not signed by the official key $FINGERPRINT. Nothing was installed."
want="$(awk -v n="$asset" '$2 == n {print $1}' "$tmp/SHA256SUMS")"
if command -v sha256sum >/dev/null; then have="$(sha256sum "$tmp/$asset" | cut -d' ' -f1)"; else have="$(shasum -a 256 "$tmp/$asset" | cut -d' ' -f1)"; fi
[[ -n "$want" && "$have" == "$want" ]] || die "$asset doesn't match its signed checksum. Nothing was installed."
ok "Signed by the official OpenPacketLab key and checksum matches"

if [[ "$os" == Darwin ]]; then
  say "Installing to ~/Applications"
  mnt="$tmp/mnt"; mkdir "$mnt"
  hdiutil attach -nobrowse -quiet -mountpoint "$mnt" "$tmp/$asset"
  mkdir -p "$HOME/Applications"
  rm -rf "$mac_app.new"
  cp -R "$mnt/OpenPacketLab.app" "$mac_app.new"
  hdiutil detach -quiet "$mnt"
  rm -rf "$mac_app" && mv "$mac_app.new" "$mac_app"
  xattr -dr com.apple.quarantine "$mac_app" 2>/dev/null || true
  ok "Installed $mac_app"
  echo "  Open it from Launchpad or: open '$mac_app'"
  exit 0
fi

say "Installing to $app_dir"
mkdir -p "$app_dir" "$bin" "$data/applications" "$data/icons/hicolor/256x256/apps"
if [[ "$format" == tarball ]]; then
  tar -xzf "$tmp/$asset" -C "$tmp"
  rm -rf "$app_dir.new" && mv "$tmp/OpenPacketLab" "$app_dir.new"
  rm -rf "$app_dir" && mv "$app_dir.new" "$app_dir"
  ln -sf "$app_dir/openpacketlab" "$bin/openpacketlab"
  cp "$app_dir/openpacketlab.png" "$data/icons/hicolor/256x256/apps/openpacketlab.png"
  sed "s|^Exec=.*|Exec=$app_dir/openpacketlab %F|" "$app_dir/openpacketlab.desktop" > "$data/applications/openpacketlab.desktop"
else
  rm -rf "$app_dir" && mkdir -p "$app_dir"
  install -m 755 "$tmp/$asset" "$app_dir/OpenPacketLab.AppImage"
  ln -sf "$app_dir/OpenPacketLab.AppImage" "$bin/openpacketlab"
  curl -fsSL "$raw/src-tauri/icons/128x128@2x.png" -o "$data/icons/hicolor/256x256/apps/openpacketlab.png" || true
  curl -fsSL "$raw/packaging/linux/openpacketlab.desktop" \
    | sed "s|^Exec=.*|Exec=$app_dir/OpenPacketLab.AppImage %F|" > "$data/applications/openpacketlab.desktop" || true
fi
command -v update-desktop-database >/dev/null && update-desktop-database "$data/applications" 2>/dev/null || true
ok "Installed. Start it from your app menu or run: openpacketlab"
case ":$PATH:" in *":$bin:"*) ;; *) echo "  Add $bin to your PATH to run it from a terminal." ;; esac
[[ "$format" == tarball ]] || echo "  (Installed the AppImage because WebKitGTK 4.1 isn't installed. It updates itself from the app.)"
