# Security

## Reporting a vulnerability

Please report security problems privately through
[GitHub's private vulnerability reporting](https://github.com/Lin8x/OpenPacketLab/security/advisories/new),
not in a public issue. Include what you found, how to reproduce it, and the version.

You'll get an answer within a week. Fixes go into a new release as soon as possible, with credit
if you'd like it.

## Supported versions

Only the latest release gets security fixes. The app updates itself, so please stay on it.

## Release signing

Official releases are built only by the GitHub Actions release workflow and signed there.
The signing keys live in GitHub secrets and an offline backup, never in the repository or in
release files.

- `SHA256SUMS` is signed with the OpenPGP key **OpenPacketLab Releases** `<lin8x.github@gmail.com>`.
  Its fingerprint is `4B13 A778 E04C 37E1 6FB3  56F6 3772 FE58 2FB1 BFCD` (also in [docs/release-key.fingerprint](docs/release-key.fingerprint),
  the README, [docs/verify.md](docs/verify.md) and the app).
- Desktop updates also carry a Tauri updater signature (minisign).
- The Android app is signed with the certificate in [docs/android-cert.sha256](docs/android-cert.sha256).
- Container images are signed with Sigstore cosign (keyless) and have an SBOM and provenance.

How to check any of these: [docs/verify.md](docs/verify.md).

## What the app does to stay safe

- Updates are fetched only over HTTPS and installed only after both signatures check out. A
  backup of your data is taken first and restored if the update fails.
- No telemetry. Update checks send no personal data ([docs/privacy.md](docs/privacy.md)).
- Backups can be encrypted (AES-256-GCM, Argon2id). Destination passwords stay on the device.
- The sync server stores Argon2id password hashes and only hashes of device tokens, rate-limits
  sign-ins, trusts proxy headers only from `OPL_TRUSTED_PROXIES`, and runs as a non-root user in
  an image with no shell. Run it behind HTTPS.
- Dependencies are kept up to date by Dependabot, and each release has an SBOM.
