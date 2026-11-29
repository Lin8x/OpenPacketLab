#!/usr/bin/env bash
# Tests install.sh against a local, freshly signed release: a good install, an idempotent re-run,
# a tampered file and a release signed by another key being rejected, and --uninstall.
#   tests/release/installer.test.sh <dir with OpenPacketLab-Linux-*.tar.gz>
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
assets="$(cd "${1:?usage: installer.test.sh <assets dir>}" && pwd)"
work="$(mktemp -d)"; trap 'kill $srv 2>/dev/null || true; rm -rf "$work"' EXIT
pass() { printf '\033[32m✓\033[0m %s\n' "$*"; }
fail() { printf '\033[31m✗\033[0m %s\n' "$*"; exit 1; }

export GNUPGHOME="$work/gnupg"; mkdir -m 700 "$GNUPGHOME"
g() { gpg --batch --yes --pinentry-mode loopback --passphrase "" "$@" 2>/dev/null; }
g --quick-gen-key "Test Release <release@example.invalid>" ed25519 sign never
g --quick-gen-key "Attacker <evil@example.invalid>" ed25519 sign never
fpr="$(gpg --with-colons --list-keys release@example.invalid | awk -F: '/^fpr/ {print $10; exit}')"

mkdir -p "$work/rel" "$work/raw/docs" "$work/raw/packaging/linux" "$work/raw/src-tauri/icons"
cp "$assets"/OpenPacketLab-Linux-*.tar.gz "$work/rel/"
(cd "$work/rel" && sha256sum * > SHA256SUMS)
g --local-user release@example.invalid --armor --detach-sign -o "$work/rel/SHA256SUMS.asc" "$work/rel/SHA256SUMS"
g --armor --export release@example.invalid > "$work/raw/docs/release-key.asc"
echo "$fpr" > "$work/raw/docs/release-key.fingerprint"
port=$((20000 + RANDOM % 20000))
(cd "$work" && python3 -m http.server "$port" --bind 127.0.0.1 >/dev/null 2>&1) & srv=$!
sleep 1
export OPL_TEST_RELEASE_URL="http://127.0.0.1:$port/rel" OPL_TEST_RAW_URL="http://127.0.0.1:$port/raw"
export HOME="$work/home" XDG_DATA_HOME="$work/home/.local/share"; mkdir -p "$HOME"
inst() { env -u GNUPGHOME bash "$ROOT/scripts/install.sh" --tarball "$@"; }

inst >/dev/null && [[ -x "$HOME/.local/share/openpacketlab/openpacketlab" && -L "$HOME/.local/bin/openpacketlab" && -f "$HOME/.local/share/openpacketlab/.tarball" ]] \
  && pass "installs per user from a signed release" || fail "install"
inst >/dev/null && pass "running it again updates in place" || fail "re-run"

cp "$work/rel/SHA256SUMS.asc" "$work/good.asc"
g --local-user evil@example.invalid --armor --detach-sign -o "$work/rel/SHA256SUMS.asc" "$work/rel/SHA256SUMS"
if inst >/dev/null 2>&1; then fail "accepted a release signed by another key"; else pass "rejects a release signed by another key"; fi
cp "$work/good.asc" "$work/rel/SHA256SUMS.asc"

f="$(ls "$work"/rel/OpenPacketLab-Linux-*.tar.gz | head -1)"; cp "$f" "$work/orig"; echo x >> "$f"
if inst >/dev/null 2>&1; then fail "accepted a tampered download"; else pass "rejects a tampered download"; fi
cp "$work/orig" "$f"

inst --uninstall >/dev/null && [[ ! -e "$HOME/.local/share/openpacketlab" && ! -e "$HOME/.local/bin/openpacketlab" ]] \
  && pass "--uninstall removes it" || fail "uninstall"
