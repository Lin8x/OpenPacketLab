//! The file of saved credentials (backup destination passwords, keys and tokens).
//!
//! Key hierarchy: a random 256-bit master key lives in the OS keychain (macOS/iOS Keychain,
//! Windows Credential Manager, the Linux Secret Service). Each time the file is written, a fresh
//! random data key encrypts it with XChaCha20-Poly1305, and the master key wraps that data key.
//! The file never holds the master key. The format is documented in docs/backup-format.md
//! ("Saved credentials").
//!
//! ```json
//! { "format": "openpacketlab-secrets", "version": 1, "alg": "XChaCha20-Poly1305",
//!   "keyId": "16 hex digits", "wrapNonce": b64, "wrappedKey": b64, "nonce": b64, "data": b64 }
//! ```
//!
//! Older files are a plain JSON map; they are still read, and are sealed on the next save. Where
//! no keychain is available (Android, or Linux without a Secret Service), the file stays a plain
//! map readable only by the user, as before, and `Protection::File` says so. A sealed file is
//! never rewritten in plain form.
//!
//! All cryptography comes from RustCrypto crates; this crate is only glue.

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use hkdf::Hkdf;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use subtle::ConstantTimeEq;
use zeroize::Zeroizing;

pub const FORMAT: &str = "openpacketlab-secrets";
pub const VERSION: u32 = 1;
pub const ALG: &str = "XChaCha20-Poly1305";
pub const SERVICE: &str = "io.github.lin8x.openpacketlab";
pub const ACCOUNT: &str = "credentials-master-key";

pub type Key = Zeroizing<[u8; 32]>;

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    /// The file was sealed with another master key.
    WrongKey,
    /// The file was changed or is damaged.
    Damaged(String),
    /// Written by a newer app.
    Newer(u32),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::WrongKey => write!(
                f,
                "the saved credentials were locked with a different keychain key"
            ),
            Error::Damaged(m) => write!(f, "the saved credentials file is damaged ({m})"),
            Error::Newer(v) => write!(
                f,
                "the saved credentials were written by a newer OpenPacketLab (format {v})"
            ),
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Sealed {
    format: String,
    version: u32,
    alg: String,
    #[serde(rename = "keyId")]
    key_id: String,
    #[serde(rename = "wrapNonce")]
    wrap_nonce: String,
    #[serde(rename = "wrappedKey")]
    wrapped_key: String,
    nonce: String,
    data: String,
}

fn random<const N: usize>() -> Zeroizing<[u8; N]> {
    let mut b = Zeroizing::new([0u8; N]);
    getrandom::getrandom(&mut *b).expect("the system random number generator failed");
    b
}

pub fn new_key() -> Key {
    random::<32>()
}

/// A short, non-secret name for a master key (HKDF-SHA256), so the file says which key it needs.
pub fn key_id(master: &[u8; 32]) -> String {
    let mut out = [0u8; 8];
    Hkdf::<Sha256>::new(None, master)
        .expand(b"openpacketlab-secrets v1 key id", &mut out)
        .expect("8 bytes is a valid HKDF length");
    out.iter().map(|b| format!("{b:02x}")).collect()
}

fn aad(version: u32, alg: &str, key_id: &str, part: &str) -> Vec<u8> {
    format!("{FORMAT}|{version}|{alg}|{key_id}|{part}").into_bytes()
}

/// Encrypts `plain` under a fresh data key wrapped by `master`. Returns the file's bytes.
pub fn seal(master: &[u8; 32], plain: &[u8]) -> Vec<u8> {
    let id = key_id(master);
    let data_key = new_key();
    let wrap_nonce = random::<24>();
    let nonce = random::<24>();
    let wrapped = XChaCha20Poly1305::new(master.into())
        .encrypt(
            XNonce::from_slice(&*wrap_nonce),
            Payload {
                msg: &*data_key,
                aad: &aad(VERSION, ALG, &id, "key"),
            },
        )
        .expect("encrypting in memory can't fail");
    let data = XChaCha20Poly1305::new((&*data_key).into())
        .encrypt(
            XNonce::from_slice(&*nonce),
            Payload {
                msg: plain,
                aad: &aad(VERSION, ALG, &id, "data"),
            },
        )
        .expect("encrypting in memory can't fail");
    let s = Sealed {
        format: FORMAT.into(),
        version: VERSION,
        alg: ALG.into(),
        key_id: id,
        wrap_nonce: B64.encode(*wrap_nonce),
        wrapped_key: B64.encode(wrapped),
        nonce: B64.encode(*nonce),
        data: B64.encode(data),
    };
    serde_json::to_vec(&s).expect("serializing a struct can't fail")
}

/// True when the bytes are a sealed file (not an old plain map).
pub fn is_sealed(bytes: &[u8]) -> bool {
    #[derive(Deserialize)]
    struct Head {
        format: Option<String>,
    }
    serde_json::from_slice::<Head>(bytes)
        .ok()
        .and_then(|h| h.format)
        .as_deref()
        == Some(FORMAT)
}

/// The key ID a sealed file needs, without opening it.
pub fn sealed_key_id(bytes: &[u8]) -> Option<String> {
    serde_json::from_slice::<Sealed>(bytes)
        .ok()
        .map(|s| s.key_id)
}

/// Decrypts a sealed file.
pub fn open(master: &[u8; 32], bytes: &[u8]) -> Result<Zeroizing<Vec<u8>>, Error> {
    let s: Sealed = serde_json::from_slice(bytes).map_err(|e| Error::Damaged(e.to_string()))?;
    if s.format != FORMAT {
        return Err(Error::Damaged("not a credentials file".into()));
    }
    if s.version > VERSION {
        return Err(Error::Newer(s.version));
    }
    if s.version != VERSION || s.alg != ALG {
        return Err(Error::Damaged(format!(
            "unknown version {} or algorithm {}",
            s.version, s.alg
        )));
    }
    if !bool::from(key_id(master).as_bytes().ct_eq(s.key_id.as_bytes())) {
        return Err(Error::WrongKey);
    }
    let dec = |what: &str, v: &str| {
        B64.decode(v)
            .map_err(|_| Error::Damaged(format!("{what} isn't base64")))
    };
    let (wrap_nonce, nonce) = (dec("wrapNonce", &s.wrap_nonce)?, dec("nonce", &s.nonce)?);
    if wrap_nonce.len() != 24 || nonce.len() != 24 {
        return Err(Error::Damaged("bad nonce length".into()));
    }
    let tampered = || Error::Damaged("it was changed or corrupted".into());
    let data_key = Zeroizing::new(
        XChaCha20Poly1305::new(master.into())
            .decrypt(
                XNonce::from_slice(&wrap_nonce),
                Payload {
                    msg: &dec("wrappedKey", &s.wrapped_key)?,
                    aad: &aad(s.version, &s.alg, &s.key_id, "key"),
                },
            )
            .map_err(|_| tampered())?,
    );
    if data_key.len() != 32 {
        return Err(tampered());
    }
    let plain = XChaCha20Poly1305::new(data_key.as_slice().into())
        .decrypt(
            XNonce::from_slice(&nonce),
            Payload {
                msg: &dec("data", &s.data)?,
                aad: &aad(s.version, &s.alg, &s.key_id, "data"),
            },
        )
        .map_err(|_| tampered())?;
    Ok(Zeroizing::new(plain))
}

// ------------------------------------------------------------------ where the master key lives

pub trait KeyStore {
    /// Ok(None) when there is no key yet; Err when the keychain can't be reached.
    fn load(&self) -> Result<Option<Key>, String>;
    fn store(&self, key: &[u8; 32]) -> Result<(), String>;
}

/// The OS keychain.
pub struct OsKeychain;

#[cfg(any(
    target_os = "macos",
    target_os = "ios",
    target_os = "windows",
    target_os = "linux",
    target_os = "freebsd",
    target_os = "openbsd"
))]
impl KeyStore for OsKeychain {
    fn load(&self) -> Result<Option<Key>, String> {
        let entry = keyring::Entry::new(SERVICE, ACCOUNT).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(s) => {
                let s = Zeroizing::new(s);
                let raw = Zeroizing::new(
                    B64.decode(s.as_bytes())
                        .map_err(|_| "the keychain entry isn't a key".to_string())?,
                );
                let mut k = Zeroizing::new([0u8; 32]);
                if raw.len() != 32 {
                    return Err("the keychain entry isn't a 256-bit key".into());
                }
                k.copy_from_slice(&raw);
                Ok(Some(k))
            }
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }
    fn store(&self, key: &[u8; 32]) -> Result<(), String> {
        let entry = keyring::Entry::new(SERVICE, ACCOUNT).map_err(|e| e.to_string())?;
        entry
            .set_password(&Zeroizing::new(B64.encode(key)))
            .map_err(|e| e.to_string())
    }
}

#[cfg(not(any(
    target_os = "macos",
    target_os = "ios",
    target_os = "windows",
    target_os = "linux",
    target_os = "freebsd",
    target_os = "openbsd"
)))]
impl KeyStore for OsKeychain {
    fn load(&self) -> Result<Option<Key>, String> {
        Err("this platform has no supported keychain yet".into())
    }
    fn store(&self, _: &[u8; 32]) -> Result<(), String> {
        Err("this platform has no supported keychain yet".into())
    }
}

/// For tests, and a model of the keychain's behaviour.
#[derive(Default)]
pub struct MemoryKeyStore {
    pub key: std::sync::Mutex<Option<[u8; 32]>>,
    pub unavailable: bool,
}

impl KeyStore for MemoryKeyStore {
    fn load(&self) -> Result<Option<Key>, String> {
        if self.unavailable {
            return Err("no keychain".into());
        }
        Ok(self.key.lock().unwrap().map(Zeroizing::new))
    }
    fn store(&self, key: &[u8; 32]) -> Result<(), String> {
        if self.unavailable {
            return Err("no keychain".into());
        }
        *self.key.lock().unwrap() = Some(*key);
        Ok(())
    }
}

// ------------------------------------------------------------------ the file

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Protection {
    /// Encrypted, with the master key in the OS keychain.
    Keychain,
    /// A file readable only by this user (no keychain available, or not migrated yet).
    File,
}

#[derive(Debug, Serialize)]
pub struct Status {
    pub protection: Protection,
    /// Something the user should know, in plain words.
    pub note: Option<String>,
}

pub struct Loaded {
    pub secrets: HashMap<String, String>,
    pub status: Status,
}

fn read(path: &Path) -> Result<Option<Zeroizing<Vec<u8>>>, String> {
    match std::fs::read(path) {
        Ok(b) => Ok(Some(Zeroizing::new(b))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Reading saved credentials: {e}")),
    }
}

fn set_aside(path: &Path) -> PathBuf {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let to = path.with_extension(format!("locked-{stamp}.json"));
    let _ = std::fs::rename(path, &to);
    to
}

/// Reads the credentials. Never changes the file except to set aside one that can't be opened.
pub fn load(path: &Path, store: &dyn KeyStore) -> Result<Loaded, String> {
    let Some(bytes) = read(path)? else {
        let protection = if store.load().is_ok() {
            Protection::Keychain
        } else {
            Protection::File
        };
        return Ok(Loaded {
            secrets: HashMap::new(),
            status: Status {
                protection,
                note: None,
            },
        });
    };
    if !is_sealed(&bytes) {
        let secrets = serde_json::from_slice(&bytes)
            .map_err(|e| format!("Reading saved credentials: {e}"))?;
        let note = store.load().is_ok().then(|| "Saved credentials will be encrypted with a key in your system keychain the next time they're saved.".to_string());
        return Ok(Loaded {
            secrets,
            status: Status {
                protection: Protection::File,
                note,
            },
        });
    }
    let master = match store.load() {
        Ok(Some(k)) => k,
        Ok(None) => {
            let to = set_aside(path);
            return Ok(Loaded {
                secrets: HashMap::new(),
                status: Status {
                    protection: Protection::Keychain,
                    note: Some(format!("The keychain key for your saved credentials is gone, so they can't be unlocked. Enter them again. The locked file was kept as {}.", to.display())),
                },
            });
        }
        Err(e) => return Err(format!("Your saved credentials are locked in the system keychain, which can't be reached right now ({e}). Unlock the keychain and try again.")),
    };
    match open(&master, &bytes) {
        Ok(plain) => {
            let secrets = serde_json::from_slice(&plain)
                .map_err(|e| format!("Reading saved credentials: {e}"))?;
            Ok(Loaded {
                secrets,
                status: Status {
                    protection: Protection::Keychain,
                    note: None,
                },
            })
        }
        Err(Error::Newer(v)) => Err(Error::Newer(v).to_string()),
        Err(e) => {
            let to = set_aside(path);
            Ok(Loaded {
                secrets: HashMap::new(),
                status: Status { protection: Protection::Keychain, note: Some(format!("Your saved credentials couldn't be unlocked: {e}. Enter them again. The old file was kept as {}.", to.display())) },
            })
        }
    }
}

/// Gets the master key, making and storing one the first time. None when there is no keychain.
fn master_key(store: &dyn KeyStore) -> Option<Key> {
    match store.load() {
        Ok(Some(k)) => Some(k),
        Ok(None) => {
            let k = new_key();
            store.store(&k).ok()?;
            // Only use a key the keychain really kept.
            match store.load() {
                Ok(Some(back)) if bool::from(back.ct_eq(&*k)) => Some(k),
                _ => None,
            }
        }
        Err(_) => None,
    }
}

fn write_private(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    {
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            opts.mode(0o600);
        }
        let mut f = opts
            .open(&tmp)
            .map_err(|e| format!("Saving credentials: {e}"))?;
        f.write_all(bytes)
            .map_err(|e| format!("Saving credentials: {e}"))?;
        f.sync_all()
            .map_err(|e| format!("Saving credentials: {e}"))?;
    }
    std::fs::rename(&tmp, path).map_err(|e| format!("Saving credentials: {e}"))
}

/// Writes the credentials: sealed when a keychain is available, otherwise a private plain file.
pub fn save(
    path: &Path,
    store: &dyn KeyStore,
    secrets: &HashMap<String, String>,
) -> Result<Status, String> {
    let plain = Zeroizing::new(
        serde_json::to_vec(secrets).map_err(|e| format!("Saving credentials: {e}"))?,
    );
    if let Some(master) = master_key(store) {
        write_private(path, &seal(&master, &plain))?;
        return Ok(Status {
            protection: Protection::Keychain,
            note: None,
        });
    }
    if read(path)?.is_some_and(|b| is_sealed(&b)) {
        return Err("Your saved credentials are encrypted with a key in the system keychain, which can't be reached right now. Unlock the keychain and try again.".into());
    }
    write_private(path, &plain)?;
    Ok(Status { protection: Protection::File, note: Some("This system has no keychain OpenPacketLab can use, so saved credentials are kept in a file only your account can read.".into()) })
}

/// How the credentials are protected now, without reading them.
pub fn status(path: &Path, store: &dyn KeyStore) -> Status {
    let sealed = read(path).ok().flatten().is_some_and(|b| is_sealed(&b));
    let keychain = store.load().is_ok();
    match (sealed, keychain) {
        (true, _) => Status { protection: Protection::Keychain, note: None },
        (false, true) => Status { protection: Protection::File, note: Some("Saved credentials will be encrypted with a key in your system keychain the next time they're saved.".into()) },
        (false, false) => Status { protection: Protection::File, note: Some("This system has no keychain OpenPacketLab can use, so saved credentials are kept in a file only your account can read.".into()) },
    }
}

#[cfg(test)]
mod tests;
