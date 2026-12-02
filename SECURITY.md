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
- Backups and exports are encrypted by default (XChaCha20-Poly1305, Argon2id at 256 MiB, a
  separate key per file, an algorithm/version/key-ID header). Destination passwords and keys stay
  on the device, encrypted under a master key in the OS keychain (desktop) or a non-extractable
  browser key. Formats: [docs/backup-format.md](docs/backup-format.md).
- The sync server stores Argon2id password hashes and only hashes of device tokens, rate-limits
  sign-ins, trusts proxy headers only from `OPL_TRUSTED_PROXIES`, and runs as a non-root user in
  an image with no shell. Run it behind HTTPS.
- Dependencies are kept up to date by Dependabot, and each release has an SBOM.

## Encryption status

What the encryption standard in this project covers today, and what's still to do:

| Area | Status |
| --- | --- |
| Backups and exports at rest | Done: XChaCha20-Poly1305, Argon2id 256 MiB, key per file, versioned header, old files still restore. |
| Saved credentials | Done on desktop and browser. Android: app-private storage only; Android Keystore wrapping is planned. |
| Saved labs on the device (IndexedDB, `.opl` files) | Not encrypted. Labs are practice topologies; encrypting them is planned with an optional app lock. |
| Sync | The server sees lab changes in plain form (over HTTPS). End-to-end encryption with X25519 + ML-KEM-768 device keys is planned. Linked devices can already be revoked. |
| Network | HTTPS everywhere. The desktop app's own HTTP client uses rustls (TLS 1.2 and 1.3) without post-quantum key exchange; browsers use their own TLS, which in current Chrome, Edge and Firefox already prefers X25519MLKEM768. |
| Release signing | Ed25519 OpenPGP key, minisign updater signatures, keyless cosign. A post-quantum signature (ML-DSA) will be added alongside once OpenPGP PQC tooling is widely available. |
| Review | No third-party cryptographic review yet, so nothing here is described as audited. |
