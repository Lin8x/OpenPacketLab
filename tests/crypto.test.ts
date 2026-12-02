// Encryption checks: frozen backups from earlier versions still restore, tampering and wrong
// passwords are refused, and the passphrase strength meter flags weak passphrases.
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { argon2idRaw, describeArchive, isEncrypted, KDF_MEMORY_KIB, KeySession, pack, unpack, PasswordNeeded } from "../src/backup/archive";
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { passphraseStrength, WEAK_BELOW } from "../src/backup/strength";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/backups/${name}`, import.meta.url), "utf8");
const lab = fixture("lab.opl");
const V2_PASSWORD = "fixture password v2";

describe("backups made by earlier versions (frozen files, never regenerate)", () => {
  it("format 2: compressed", async () => {
    expect(await unpack(fixture("v2-gzip.oplbackup"))).toBe(lab);
  });

  it("format 2: encrypted (Argon2id + AES-256-GCM), with and without compression", async () => {
    for (const f of ["v2-encrypted.oplbackup", "v2-encrypted-nogzip.oplbackup"]) {
      await expect(unpack(fixture(f))).rejects.toBeInstanceOf(PasswordNeeded);
      await expect(unpack(fixture(f), "not the password")).rejects.toThrow(/Wrong pass/);
      expect(await unpack(fixture(f), V2_PASSWORD)).toBe(lab);
    }
  }, 30_000);

  it("format 3: compressed, and encrypted (XChaCha20-Poly1305, Argon2id 256 MiB)", async () => {
    expect(await unpack(fixture("v3-gzip.oplbackup"))).toBe(lab);
    await expect(unpack(fixture("v3-encrypted.oplbackup"), "fixture password v2")).rejects.toThrow(/Wrong pass/);
    expect(await unpack(fixture("v3-encrypted.oplbackup"), "fixture password v3")).toBe(lab);
  }, 30_000);

  it("format 2: every authenticated header field and every ciphertext byte is checked", async () => {
    const env = JSON.parse(fixture("v2-encrypted.oplbackup"));
    const bad = (e: object) => expect(unpack(JSON.stringify(e), V2_PASSWORD)).rejects.toThrow();
    await bad({ ...env, compression: "none" });
    await bad({ ...env, version: 1 });
    await bad({ ...env, encryption: { ...env.encryption, iv: btoa("x".repeat(12)) } });
    await bad({ ...env, encryption: { ...env.encryption, salt: btoa("y".repeat(16)) } });
    await bad({ ...env, encryption: { ...env.encryption, cipher: "AES-128-CBC" } });
    const raw = Uint8Array.from(atob(env.data), (c) => c.charCodeAt(0));
    for (const i of [0, raw.length >> 1, raw.length - 1]) {
      const t = raw.slice();
      t[i] ^= 1;
      await bad({ ...env, data: btoa(String.fromCharCode(...t)) });
    }
  }, 60_000);
});

const h = (s: string) => Uint8Array.from(s.match(/../g)!.map((x) => parseInt(x, 16)));
const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

describe("known-answer tests for the primitives", () => {
  it("XChaCha20-Poly1305 (draft-irtf-cfrg-xchacha, A.3.1)", () => {
    const key = h("808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f");
    const nonce = h("404142434445464748494a4b4c4d4e4f5051525354555657");
    const aad = h("50515253c0c1c2c3c4c5c6c7");
    const pt = new TextEncoder().encode("Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.");
    const ct =
      "bd6d179d3e83d43b9576579493c0e939572a1700252bfaccbed2902c21396cbb731c7f1b0b4aa6440bf3a82f4eda7e39ae64c6708c54c216cb96b72e1213b4522f8c9ba40db5d945b11b69b982c1bb9e3f3fac2bc369488f76b2383565d3fff921f9664c97637da9768812f615c68b13b52e" +
      "c0875924c1c7987947deafd8780acf49";
    expect(toHex(xchacha20poly1305(key, nonce, aad).encrypt(pt))).toBe(ct);
    expect(xchacha20poly1305(key, nonce, aad).decrypt(h(ct))).toEqual(pt);
  });

  it("Argon2id v1.3 (reference implementation test vector)", async () => {
    const out = await argon2idRaw("password", new TextEncoder().encode("somesalt"), { memoryKiB: 65536, iterations: 2, parallelism: 1 });
    expect(toHex(out)).toBe("09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7");
  }, 30_000);
});

describe("format 3 (XChaCha20-Poly1305, Argon2id, key ID)", () => {
  const PW = "orbit velvet crane mosaic";
  const fast = () => new KeySession(PW, { memoryKiB: 1024, iterations: 1 });

  it("writes 256 MiB Argon2id by default, with an algorithm, version and key ID header", async () => {
    const e = await pack(lab, { compress: true, password: PW });
    const env = JSON.parse(e);
    expect(env).toMatchObject({ format: "openpacketlab-backup", version: 3, compression: "gzip" });
    expect(env.encryption).toMatchObject({ alg: "XChaCha20-Poly1305", kdf: "argon2id", memoryKiB: KDF_MEMORY_KIB, parallelism: 1 });
    expect(env.encryption.iterations).toBeGreaterThanOrEqual(2);
    expect(env.encryption.keyId).toMatch(/^[0-9a-f]{16}$/);
    expect(env.sha256).toBeUndefined(); // no plaintext checksum next to ciphertext
    expect(describeArchive(e)).toMatchObject({ version: 3, encrypted: true, alg: "XChaCha20-Poly1305", keyId: env.encryption.keyId });
    expect(e).not.toContain("Fixture");
    expect(await unpack(e, PW)).toBe(lab);
  }, 60_000);

  it("gives every file its own key, salt and nonce, even within one run", async () => {
    const keys = fast();
    const a = JSON.parse(await pack(lab, { compress: false, password: PW, keys }));
    const b = JSON.parse(await pack(lab, { compress: false, password: PW, keys }));
    expect(a.encryption.fileSalt).not.toBe(b.encryption.fileSalt);
    expect(a.encryption.nonce).not.toBe(b.encryption.nonce);
    expect(a.data).not.toBe(b.data);
    expect(a.encryption.keyId).toBe(b.encryption.keyId); // same passphrase and run
    keys.wipe();
  });

  it("rejects a wrong passphrase and any change to the header or ciphertext", async () => {
    const keys = fast();
    const e = await pack(lab, { compress: true, password: PW, keys });
    await expect(unpack(e)).rejects.toBeInstanceOf(PasswordNeeded);
    await expect(unpack(e, "not it")).rejects.toThrow(/Wrong pass/);
    expect(isEncrypted(e)).toBe(true);
    const env = JSON.parse(e);
    const bad = (x: object) => expect(unpack(JSON.stringify(x), PW, keys)).rejects.toThrow();
    for (const [k, v] of Object.entries({ compression: "none", size: env.size + 1, version: 2 })) await bad({ ...env, [k]: v });
    for (const [k, v] of Object.entries({ alg: "AES-256-GCM", iterations: 2, memoryKiB: 2048, salt: btoa("s".repeat(16)), fileSalt: btoa("f".repeat(32)), nonce: btoa("n".repeat(24)), keyId: "0".repeat(16) }))
      await bad({ ...env, encryption: { ...env.encryption, [k]: v } });
    await bad({ ...env, encryption: { ...env.encryption, memoryKiB: 1 << 30 } }); // absurd settings refused up front
    const raw = Uint8Array.from(atob(env.data), (c) => c.charCodeAt(0));
    for (const i of [0, raw.length >> 1, raw.length - 1]) {
      const t = raw.slice();
      t[i] ^= 0x80;
      await bad({ ...env, data: btoa(String.fromCharCode(...t)) });
    }
    keys.wipe();
  }, 60_000);

  it("migrates: a format 2 backup read back is written as format 3", async () => {
    const old = await unpack(fixture("v2-encrypted.oplbackup"), V2_PASSWORD);
    const keys = fast();
    const again = await pack(old, { compress: true, password: V2_PASSWORD, keys });
    expect(JSON.parse(again).version).toBe(3);
    expect(await unpack(again, V2_PASSWORD, keys)).toBe(lab);
    keys.wipe();
  }, 30_000);

  it("wipes root keys", async () => {
    const keys = fast();
    const root = await keys.root(keys.salt, keys.params);
    expect(root.some((b) => b !== 0)).toBe(true);
    keys.wipe();
    expect(root.every((b) => b === 0)).toBe(true);
  });
});

describe("passphrase strength", () => {
  it("flags common, short and word-plus-number passphrases", () => {
    for (const pw of ["password", "Password1!", "qwerty123", "letmein", "summer2026", "abcdefgh", "aaaaaaaaaaaa", "cisco123", "R0uter!"]) {
      expect(passphraseStrength(pw).score, pw).toBeLessThan(WEAK_BELOW);
      expect(passphraseStrength(pw).hint, pw).toBeTruthy();
    }
  });

  it("accepts long random passphrases and diceware-style word lists", () => {
    for (const pw of ["correct horse battery staple", "vT9#qL2!mZ8@xR4$", "orbit-velvet-crane-mosaic-tundra", "Gx7pQ2mW9rLk4sTz"]) {
      expect(passphraseStrength(pw).score, pw).toBeGreaterThanOrEqual(WEAK_BELOW);
    }
    expect(passphraseStrength("")).toMatchObject({ score: 0, label: "" });
  });
});

describe("logs never keep secrets", async () => {
  const { scrub } = await import("../src/ui/log");
  it("redacts passphrases, tokens and key material", () => {
    const s = JSON.stringify(scrub({ msg: "Authorization: Bearer abc.def.ghi passphrase=hunter22 token: xyz", archivePassword: "p", salt: "s", nonce: "n", ok: "fine" }));
    for (const leak of ["abc.def.ghi", "hunter22", "xyz", '"p"', '"s"', '"n"']) expect(s).not.toContain(leak);
    expect(s).toContain("fine");
  });
});

describe("saved credentials in the browser", () => {
  it("are sealed with a non-extractable device key, and old plain ones migrate on next write", async () => {
    // @ts-expect-error: the package ships no types for its side-effect entry
    await import("fake-indexeddb/auto");
    const ls = new Map<string, string>();
    (globalThis as Record<string, unknown>).localStorage = { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => ls.set(k, v), removeItem: (k: string) => ls.delete(k), key: () => null, length: 0 };
    ls.set("openpacketlab.secrets", JSON.stringify({ "dst_a.password": "hunter2" })); // written by 0.1.4
    vi.resetModules();
    const { secrets } = await import("../src/backup/env");
    expect(await secrets.get("dst_a", "password")).toBe("hunter2");
    expect(ls.get("openpacketlab.secrets")).toContain("hunter2"); // reading doesn't rewrite
    await secrets.set("dst_a", "token", "tok-123");
    const sealed = ls.get("openpacketlab.secrets")!;
    expect(JSON.parse(sealed)).toMatchObject({ format: "openpacketlab-secrets", version: 1, alg: "XChaCha20-Poly1305", wrapAlg: "AES-256-GCM" });
    expect(sealed).not.toMatch(/hunter2|tok-123/);
    expect(await secrets.protection()).toMatchObject({ protection: "device-key", note: null });

    const vault = await import("../src/backup/vault");
    expect(JSON.parse(await vault.open(sealed))).toEqual({ "dst_a.password": "hunter2", "dst_a.token": "tok-123" });
    const f = JSON.parse(sealed);
    for (const k of ["keyId", "wrapIv", "wrappedKey", "nonce", "data"]) {
      const t = { ...f, [k]: k === "keyId" ? "0".repeat(16) : btoa(String.fromCharCode(...Uint8Array.from(atob(f[k]), (c, i) => c.charCodeAt(0) ^ (i === 0 ? 1 : 0)))) };
      await expect(vault.open(JSON.stringify(t)), k).rejects.toThrow();
    }
    const dk = await new Promise<{ key: CryptoKey }>((ok) => {
      const r = indexedDB.open("openpacketlab-keys", 1);
      r.onsuccess = () => {
        const g = r.result.transaction("keys").objectStore("keys").get("credentials-master");
        g.onsuccess = () => ok(g.result);
      };
    });
    expect(dk.key.extractable).toBe(false);
  });
});
