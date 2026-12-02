# Verifying downloads

Every release is signed. You can check that a file came from the OpenPacketLab release workflow
and wasn't changed on the way.

## The release key

Releases are signed with this OpenPGP key (Ed25519): **OpenPacketLab Releases** `<lin8x.github@gmail.com>`

```
Fingerprint: 4B13 A778 E04C 37E1 6FB3  56F6 3772 FE58 2FB1 BFCD
```

The same fingerprint is in the [README](../README.md), [SECURITY.md](../SECURITY.md), the app
(*Settings > About and updates > Verification*) and on
[keys.openpgp.org](https://keys.openpgp.org/). The public key is
[docs/release-key.asc](release-key.asc). If the fingerprints anywhere disagree, don't trust the
download, and please report it ([SECURITY.md](../SECURITY.md)).

The Android app's signing certificate (SHA-256) is in [android-cert.sha256](android-cert.sha256).

## Quick check

```sh
curl -fsSL https://raw.githubusercontent.com/Lin8x/OpenPacketLab/main/scripts/verify.sh | bash -s -- OpenPacketLab-macOS.dmg
```

Run it in the folder with the download. It fetches `SHA256SUMS` and `SHA256SUMS.asc` from the same
release, checks the signature against the pinned fingerprint, then the file's SHA-256. Add
`--version 0.2.0` for an older release.

## By hand

```sh
gpg --recv-keys 4B13A778E04C37E16FB356F63772FE582FB1BFCD        # or: gpg --import release-key.asc
gpg --verify SHA256SUMS.asc SHA256SUMS
sha256sum --check --ignore-missing SHA256SUMS      # macOS: shasum -a 256 --check --ignore-missing SHA256SUMS
```

`gpg` must say **Good signature from "OpenPacketLab Releases"** and show the fingerprint above.

Windows (PowerShell), after checking the signature with Gpg4win:

```powershell
(Get-FileHash .\OpenPacketLab-Windows-x64-setup.exe -Algorithm SHA256).Hash
```

and compare with the line in `SHA256SUMS`.

## Android

```sh
apksigner verify --print-certs OpenPacketLab.apk | grep SHA-256
```

must print the fingerprint in [android-cert.sha256](android-cert.sha256). Android itself refuses
an update signed with another key.

## Container images

Images are signed with Sigstore (keyless, from the release workflow) and carry an SBOM and build
provenance:

```sh
cosign verify ghcr.io/lin8x/openpacketlab:latest \
  --certificate-identity-regexp '^https://github.com/Lin8x/OpenPacketLab/\.github/workflows/release\.yml@' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

## Build provenance

Release files have GitHub build attestations:

```sh
gh attestation verify OpenPacketLab-Linux-x86_64.AppImage --repo Lin8x/OpenPacketLab
```

## Inside the app

*Settings > About and updates > Verification* checks the running program against the signed
`BINARIES.sha256` of its release. Updates are only downloaded over HTTPS and installed after
passing both the updater signature and the signed `SHA256SUMS`.

## Key rotation

The key is used only by the release workflow (from GitHub secrets) and has an offline backup. If
it ever has to change, the new key is announced in a release signed with the old key, the
fingerprint is updated in every place listed above, and the old key is revoked on
keys.openpgp.org if it was compromised. A key change that isn't announced this way is not genuine.

## Post-quantum signatures

The Ed25519 signature stays. Once OpenPGP post-quantum signatures (ML-DSA, RFC 9580 extensions)
are supported by the common tools (GnuPG, Sequoia, `rpgp` inside the app), releases will carry a
second, ML-DSA signature next to the Ed25519 one, announced the same way as a key change. Until
then, verify with the Ed25519 key above.
