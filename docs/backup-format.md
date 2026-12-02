# Encrypted file formats

This page specifies every file OpenPacketLab encrypts, so other tools can read them and so the
formats can be checked. All cryptography comes from audited, maintained libraries; the app only
wires them together:

| Where | Library |
| --- | --- |
| XChaCha20-Poly1305 in the app's web code | [`@noble/ciphers`](https://github.com/paulmillr/noble-ciphers) (audited by Cure53) |
| Argon2id in the app's web code | [`hash-wasm`](https://github.com/Daninet/hash-wasm) (the reference C implementation, compiled to WebAssembly) |
| HKDF-SHA256, AES-256-GCM, random numbers in the web code | WebCrypto (the platform's own implementation) |
| XChaCha20-Poly1305, HKDF-SHA256 in the desktop app | RustCrypto [`chacha20poly1305`](https://crates.io/crates/chacha20poly1305) (audited by NCC Group), [`hkdf`](https://crates.io/crates/hkdf) |
| The OS keychain | [`keyring`](https://crates.io/crates/keyring) |

Nothing here has had an independent cryptographic review yet. Until it has, don't describe it as
"audited".

## Backups and exports (`.oplbackup`, `.oplbundle`)

A plain backup or export is the lab itself (`.opl`, JSON), or a bundle of labs (`.oplbundle`).
A compressed or encrypted one is a JSON envelope:

```json
{
  "format": "openpacketlab-backup",
  "version": 3,
  "compression": "gzip",
  "size": 245,
  "encryption": {
    "alg": "XChaCha20-Poly1305",
    "kdf": "argon2id",
    "memoryKiB": 262144,
    "iterations": 3,
    "parallelism": 1,
    "salt": "base64, 16 bytes",
    "fileSalt": "base64, 32 bytes",
    "nonce": "base64, 24 bytes",
    "keyId": "16 hex digits"
  },
  "created": "2026-12-02T02:40:48.176Z",
  "app": "0.1.5",
  "data": "base64"
}
```

`encryption` is `null` for a compressed-only file, which then has `"sha256"`: the lowercase hex
SHA-256 of the lab before compression. Encrypted files leave the checksum out, because a checksum
of the plaintext would let someone confirm a guess at the contents; the authentication tag covers
integrity instead.

### Reading format 3

1. `root = Argon2id(passphrase as UTF-8, salt, m = memoryKiB, t = iterations, p = parallelism,
   version 0x13, 32 bytes)`.
2. `keyId' = hex(HKDF-SHA256(ikm = root, salt = empty, info = "openpacketlab-backup v3 key id", 8 bytes))`.
   If it differs from `keyId` (compared in constant time), the passphrase is wrong. This lets the
   app say so before decrypting.
3. `key = HKDF-SHA256(ikm = root, salt = fileSalt, info = "openpacketlab-backup v3 data key", 32 bytes)`.
   Every file has its own random `fileSalt`, so no two files share a data key, even when one
   backup run writes many files with one Argon2id result.
4. `aad` is the UTF-8 of these values joined with `|`:
   `openpacketlab-backup|3|compression|size|alg|kdf|memoryKiB|iterations|parallelism|salt|fileSalt|nonce|keyId`.
   Changing any header field makes decryption fail.
5. `body = XChaCha20-Poly1305-Decrypt(key, nonce, data, aad)`.
6. If `compression` is `gzip`, gunzip `body`. Its length must equal `size`. Decode as UTF-8.

Writers choose `memoryKiB = 262144` (256 MiB), `parallelism = 1`, and `iterations` tuned on each
device so that deriving a key takes about one second (at least 2, at most 10). Readers refuse
files asking for more than 4 GiB or 64 passes, so a crafted header can't hang the app.

### Older formats

Readers keep accepting every older format; writers always write the newest, so old files move to
the newest format the next time they're written. Frozen examples of each format live in
[tests/fixtures/backups](../tests/fixtures/backups) and are restored by every test run.

- **Format 2** (0.1.0 to 0.1.4): `encryption` is `{ "cipher": "AES-256-GCM", "kdf": "argon2id",
  "memoryKiB": 65536, "iterations": 3, "parallelism": 1, "salt", "iv" }`. The Argon2id output
  is the AES-256-GCM key directly, the 12-byte `iv` is the nonce, and the associated data is
  `openpacketlab-backup/2/<compression>`. Every file has `sha256`.

A file whose `version` is newer than the reader knows is refused with a message to update.

### Checking a file before restoring it

The header is readable without the passphrase: `format`, `version`, `encryption.alg` and
`encryption.keyId` say what the file is and which passphrase it needs. *Check the latest backup of
this lab* in the app goes further and restores it in memory as a dry run.

## Saved credentials

Backup destination passwords, private keys and OAuth tokens are kept on the device only.

```json
{
  "format": "openpacketlab-secrets",
  "version": 1,
  "alg": "XChaCha20-Poly1305",
  "keyId": "16 hex digits",
  "wrapNonce": "base64, 24 bytes",
  "wrappedKey": "base64",
  "nonce": "base64, 24 bytes",
  "data": "base64"
}
```

**Desktop** (`secrets.json` in the app's configuration folder): a random 256-bit master key is
stored in the OS keychain (macOS and iOS Keychain, Windows Credential Manager, the Linux Secret
Service such as GNOME Keyring or KWallet) under the service `io.github.lin8x.openpacketlab`,
account `credentials-master-key`. Every write makes a fresh random data key.

- `keyId = hex(HKDF-SHA256(ikm = master, salt = empty, info = "openpacketlab-secrets v1 key id", 8 bytes))`
- `wrappedKey = XChaCha20-Poly1305(master, wrapNonce, dataKey, aad = "openpacketlab-secrets|1|XChaCha20-Poly1305|<keyId>|key")`
- `data = XChaCha20-Poly1305(dataKey, nonce, JSON map, aad = "openpacketlab-secrets|1|XChaCha20-Poly1305|<keyId>|data")`

If there is no keychain (Android today, Linux without a Secret Service), the file is a plain JSON
map that only your account can read, as in 0.1.4, and the backup settings say so. A sealed file is
never rewritten in plain form. If the keychain key is lost, the sealed file is set aside as
`secrets.locked-<time>.json` and the app asks for the credentials again.

**Browser** (local storage key `openpacketlab.secrets`): the same layout plus
`"wrapAlg": "AES-256-GCM"` and a `"wrapIv"` (12 bytes). The data key is wrapped by a
non-extractable AES-256-GCM WebCrypto key kept in IndexedDB (`openpacketlab-keys`), and `keyId` is
a random ID stored with that key. Associated data adds the wrap algorithm:
`openpacketlab-secrets|1|XChaCha20-Poly1305|AES-256-GCM|<keyId>|key` (or `|data`). A browser has
no hardware key store, so this stops the credentials from being read as text out of local storage,
a profile copy or a disk image, but code running on the app's own pages can still use the key.

Credentials saved by 0.1.4 and earlier (a plain JSON map) are still read, and are sealed the next
time any credential is saved.
