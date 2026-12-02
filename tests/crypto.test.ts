// Encryption checks: frozen backups from earlier versions still restore, tampering and wrong
// passwords are refused, and the passphrase strength meter flags weak passphrases.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { unpack, PasswordNeeded } from "../src/backup/archive";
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
      await expect(unpack(fixture(f), "not the password")).rejects.toThrow(/Wrong password/);
      expect(await unpack(fixture(f), V2_PASSWORD)).toBe(lab);
    }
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
