#!/usr/bin/env bash
# Creates the release signing keys once, on your own computer, and stores them as GitHub secrets.
# The private keys never leave this machine except into GitHub's encrypted secrets and the offline
# backup folder this script writes. Run it again any time: keys that already exist are kept.
#
#   ./scripts/keys.sh            create what's missing, upload secrets, write the public keys
#   ./scripts/keys.sh --check    only report which keys and secrets exist
#
# It creates:
#   1. the OpenPGP release key      signs SHA256SUMS (SHA256SUMS.asc); every installer and the
#                                    in-app updater check it          -> docs/release-key.asc
#   2. the updater key (minisign)   Tauri's built-in updater signature -> src-tauri/updater.pub
#   3. the Android signing keystore  signs OpenPacketLab.apk; must never change, or installed apps
#                                    can't update                      -> docs/android-cert.sha256
#
# Needs: gpg, gh (signed in with access to the repo), node/npm, and keytool (any Java JDK).
# Afterwards commit the public files it lists and keep the backup folder on an offline drive.
source "$(dirname "$0")/_lib.sh"

NAME="OpenPacketLab Releases"
EMAIL="lin8x.github@gmail.com"
REPO="Lin8x/OpenPacketLab"
check_only=0
[[ "${1:-}" == "--check" ]] && check_only=1
[[ "${1:-}" == -h || "${1:-}" == --help ]] && { sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0; }

for t in gpg gh node keytool openssl; do have "$t" || die "$t is not installed. See ./scripts/doctor.sh"; done
gh auth status >/dev/null 2>&1 || die "Sign in to GitHub first: gh auth login"
secrets="$(gh secret list --repo "$REPO" --json name -q '.[].name' 2>/dev/null)" || die "Can't read the secrets of $REPO. You need admin access."
has_secret() { grep -qx "$1" <<<"$secrets"; }
put_secret() { printf '%s' "$2" | gh secret set "$1" --repo "$REPO" >/dev/null && ok "secret $1 saved"; }
pass() { openssl rand -base64 33 | tr -d '\n/+=' | head -c 40; }

backup="$HOME/OpenPacketLab-release-keys"
mkdir -p "$backup"; chmod 700 "$backup"

step "1. OpenPGP release key"
if has_secret RELEASE_GPG_PRIVATE_KEY; then
  ok "already in GitHub secrets (kept)"
elif (( check_only )); then
  warn "missing"
else
  export GNUPGHOME="$backup/gnupg"; mkdir -p "$GNUPGHOME"; chmod 700 "$GNUPGHOME"
  gpass="$(pass)"
  gpg --batch --pinentry-mode loopback --passphrase "$gpass" --quick-gen-key "$NAME <$EMAIL>" ed25519 sign never
  fpr="$(gpg --with-colons --list-keys "$EMAIL" | awk -F: '/^fpr/ {print $10; exit}')"
  gpg --armor --export "$fpr" > "$ROOT/docs/release-key.asc"
  echo "$fpr" > "$ROOT/docs/release-key.fingerprint"
  gpg --batch --pinentry-mode loopback --passphrase "$gpass" --armor --export-secret-keys "$fpr" > "$backup/release-key-private.asc"
  printf '%s\n' "$gpass" > "$backup/release-key-passphrase.txt"
  cp "$GNUPGHOME/openpgp-revocs.d/$fpr.rev" "$backup/release-key-revocation.rev" 2>/dev/null || true
  put_secret RELEASE_GPG_PRIVATE_KEY "$(cat "$backup/release-key-private.asc")"
  put_secret RELEASE_GPG_PASSPHRASE "$gpass"
  ok "fingerprint $fpr"
  read -rp "Publish the public key on keys.openpgp.org now? It emails $EMAIL a link to confirm. [Y/n] " a
  if [[ ! "$a" =~ ^[Nn] ]]; then
    gpg --keyserver hkps://keys.openpgp.org --send-keys "$fpr" && ok "uploaded; click the link in the email so people can find it by address"
  fi
fi

step "2. Updater key (Tauri / minisign)"
if has_secret TAURI_SIGNING_PRIVATE_KEY; then
  ok "already in GitHub secrets (kept)"
elif (( check_only )); then
  warn "missing"
else
  upass="$(pass)"
  npx --yes @tauri-apps/cli signer generate --ci -p "$upass" -w "$backup/updater.key" -f >/dev/null
  cp "$backup/updater.key.pub" "$ROOT/src-tauri/updater.pub"
  printf '%s\n' "$upass" > "$backup/updater-key-passphrase.txt"
  put_secret TAURI_SIGNING_PRIVATE_KEY "$(cat "$backup/updater.key")"
  put_secret TAURI_SIGNING_PRIVATE_KEY_PASSWORD "$upass"
fi

step "3. Android signing keystore"
if has_secret ANDROID_KEYSTORE_BASE64; then
  ok "already in GitHub secrets (kept)"
elif (( check_only )); then
  warn "missing"
else
  apass="$(pass)"
  ks="$backup/openpacketlab-release.jks"
  keytool -genkeypair -keystore "$ks" -storetype PKCS12 -alias openpacketlab -keyalg RSA -keysize 4096 \
    -validity 36500 -storepass "$apass" -keypass "$apass" -dname "CN=$NAME, O=OpenPacketLab" >/dev/null
  printf '%s\n' "$apass" > "$backup/android-keystore-passphrase.txt"
  keytool -list -v -keystore "$ks" -storepass "$apass" -alias openpacketlab \
    | awk '/SHA256:/ {print $2; exit}' > "$ROOT/docs/android-cert.sha256"
  put_secret ANDROID_KEYSTORE_BASE64 "$(base64 < "$ks" | tr -d '\n')"
  put_secret ANDROID_KEYSTORE_PASSWORD "$apass"
  put_secret ANDROID_KEY_ALIAS openpacketlab
  ok "certificate SHA-256 $(cat "$ROOT/docs/android-cert.sha256")"
fi

(( check_only )) && exit 0
step "Done"
echo "Commit the public halves:"
echo "  git add docs/release-key.asc docs/release-key.fingerprint docs/android-cert.sha256 src-tauri/updater.pub"
echo "  git commit -m 'Add release public keys' && git push"
echo
warn "Your private keys and passphrases are in $backup"
echo "  Copy that folder to an offline drive (or a password manager), then delete it from this computer."
echo "  If you lose them, releases can still be signed from GitHub, but you can't recover the keys elsewhere."
