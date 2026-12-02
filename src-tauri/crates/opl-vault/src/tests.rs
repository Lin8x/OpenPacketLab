use super::*;

const MASTER: [u8; 32] = [7u8; 32];
/// A sealed file made by version 1 with MASTER. Frozen: never regenerate it.
const FIXTURE_V1: &str = include_str!("../tests/sealed-v1.json");
const FIXTURE_PLAIN: &str =
    r#"{"dst_a.password":"hunter2","dst_a.privateKey":"-----BEGIN OPENSSH PRIVATE KEY-----"}"#;

fn h(s: &str) -> Vec<u8> {
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
        .collect()
}

fn map() -> HashMap<String, String> {
    serde_json::from_str(FIXTURE_PLAIN).unwrap()
}

#[test]
fn xchacha20poly1305_known_answer() {
    // draft-irtf-cfrg-xchacha-03, A.3.1
    let key = h("808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f");
    let nonce = h("404142434445464748494a4b4c4d4e4f5051525354555657");
    let aad = h("50515253c0c1c2c3c4c5c6c7");
    let pt = b"Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.";
    let want = h(concat!(
        "bd6d179d3e83d43b9576579493c0e939572a1700252bfaccbed2902c21396cbb731c7f1b0b4aa6440bf3a82f4eda7e39ae64c6708c54c216cb96b72e1213b4522f8c9ba40db5d945b11b69b982c1bb9e3f3fac2bc369488f76b2383565d3fff921f9664c97637da9768812f615c68b13b52e",
        "c0875924c1c7987947deafd8780acf49"
    ));
    let c = XChaCha20Poly1305::new(key.as_slice().into());
    assert_eq!(
        c.encrypt(XNonce::from_slice(&nonce), Payload { msg: pt, aad: &aad })
            .unwrap(),
        want
    );
}

#[test]
fn seals_and_opens_with_a_fresh_data_key_each_time() {
    let a = seal(&MASTER, b"hunter2 stuff");
    let b = seal(&MASTER, b"hunter2 stuff");
    assert_ne!(a, b);
    assert!(is_sealed(&a) && !is_sealed(FIXTURE_PLAIN.as_bytes()));
    assert!(!String::from_utf8_lossy(&a).contains("hunter2"));
    assert_eq!(&**open(&MASTER, &a).unwrap(), b"hunter2 stuff");
    assert_eq!(sealed_key_id(&a), Some(key_id(&MASTER)));
}

#[test]
fn frozen_version_1_file_still_opens() {
    let plain = open(&MASTER, FIXTURE_V1.as_bytes()).unwrap();
    assert_eq!(
        serde_json::from_slice::<HashMap<String, String>>(&plain).unwrap(),
        map()
    );
}

#[test]
fn rejects_a_wrong_key_and_any_tampering() {
    let file = seal(&MASTER, b"{}");
    assert_eq!(open(&[8u8; 32], &file), Err(Error::WrongKey));
    let v: serde_json::Value = serde_json::from_slice(&file).unwrap();
    for (k, bad) in [
        ("alg", "AES-256-GCM".into()),
        ("keyId", "0000000000000000".into()),
        ("version", serde_json::json!(0)),
        ("format", "x".into()),
    ] {
        let mut t = v.clone();
        t[k] = bad;
        assert!(
            open(&MASTER, &serde_json::to_vec(&t).unwrap()).is_err(),
            "{k}"
        );
    }
    let mut t = v.clone();
    t["version"] = serde_json::json!(99);
    assert_eq!(
        open(&MASTER, &serde_json::to_vec(&t).unwrap()),
        Err(Error::Newer(99))
    );
    for k in ["wrapNonce", "wrappedKey", "nonce", "data"] {
        let mut raw = B64.decode(v[k].as_str().unwrap()).unwrap();
        raw[0] ^= 1;
        let mut t = v.clone();
        t[k] = B64.encode(raw).into();
        assert!(
            matches!(
                open(&MASTER, &serde_json::to_vec(&t).unwrap()),
                Err(Error::Damaged(_))
            ),
            "{k}"
        );
    }
}

#[test]
fn migrates_a_plain_file_on_the_next_save() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("secrets.json");
    std::fs::write(&p, FIXTURE_PLAIN).unwrap();
    let ks = MemoryKeyStore::default();
    let l = load(&p, &ks).unwrap();
    assert_eq!(l.secrets, map());
    assert_eq!(l.status.protection, Protection::File);
    assert!(
        std::fs::read_to_string(&p).unwrap().contains("hunter2"),
        "loading doesn't rewrite"
    );
    assert_eq!(
        save(&p, &ks, &l.secrets).unwrap().protection,
        Protection::Keychain
    );
    let on_disk = std::fs::read(&p).unwrap();
    assert!(is_sealed(&on_disk) && !String::from_utf8_lossy(&on_disk).contains("hunter2"));
    assert_eq!(load(&p, &ks).unwrap().secrets, map());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            std::fs::metadata(&p).unwrap().permissions().mode() & 0o777,
            0o600
        );
    }
}

#[test]
fn without_a_keychain_keeps_a_private_file_but_never_downgrades() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("secrets.json");
    let none = MemoryKeyStore {
        unavailable: true,
        ..Default::default()
    };
    assert_eq!(
        save(&p, &none, &map()).unwrap().protection,
        Protection::File
    );
    assert_eq!(load(&p, &none).unwrap().secrets, map());

    let ks = MemoryKeyStore::default();
    save(&p, &ks, &map()).unwrap();
    assert!(
        save(&p, &none, &map()).is_err(),
        "a sealed file is never rewritten in plain form"
    );
    assert!(
        load(&p, &none).is_err(),
        "and isn't treated as empty while the keychain is locked"
    );
    assert!(is_sealed(&std::fs::read(&p).unwrap()));
}

#[test]
fn a_lost_keychain_key_sets_the_file_aside() {
    let dir = tempfile::tempdir().unwrap();
    let p = dir.path().join("secrets.json");
    save(&p, &MemoryKeyStore::default(), &map()).unwrap();
    let fresh = MemoryKeyStore::default(); // the entry is gone
    let l = load(&p, &fresh).unwrap();
    assert!(l.secrets.is_empty() && l.status.note.unwrap().contains("Enter them again"));
    assert!(!p.exists());
    assert_eq!(
        std::fs::read_dir(dir.path()).unwrap().count(),
        1,
        "the locked file is kept"
    );
}
