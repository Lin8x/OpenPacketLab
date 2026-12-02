// Saved credentials in the browser: sealed in local storage with a device key.
//
// The desktop app keeps its master key in the OS keychain (src-tauri/crates/opl-vault). A browser
// has no keychain, so the closest thing is used: a non-extractable AES-256-GCM key made by
// WebCrypto and kept in IndexedDB. Script can use it but never read it out, so the credentials
// can't be copied out of local storage, a profile backup or a disk image as text. Anything running
// on this site's own pages can still use the key; that limit is in docs/backup-format.md.
//
// Each write uses a fresh XChaCha20-Poly1305 data key, wrapped by the device key, in the same
// header layout as the desktop file (format "openpacketlab-secrets", version 1).

import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { b64, unb64, constantTimeEqual } from "./archive";

export const SECRETS_FORMAT = "openpacketlab-secrets";
const VERSION = 1;
const ALG = "XChaCha20-Poly1305";
const WRAP = "AES-256-GCM";
const DB = "openpacketlab-keys";
const STORE = "keys";
const ENTRY = "credentials-master";

interface DeviceKey {
  id: string;
  key: CryptoKey;
}

interface SealedFile {
  format: typeof SECRETS_FORMAT;
  version: number;
  alg: string;
  wrapAlg: string;
  keyId: string;
  wrapIv: string;
  wrappedKey: string;
  nonce: string;
  data: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
const aad = (f: Pick<SealedFile, "version" | "alg" | "wrapAlg" | "keyId">, part: string) => enc.encode([SECRETS_FORMAT, f.version, f.alg, f.wrapAlg, f.keyId, part].join("|"));

export const available = () => typeof indexedDB !== "undefined" && typeof crypto?.subtle !== "undefined";

function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const r = run(db.transaction(STORE, mode).objectStore(STORE));
      r.onsuccess = () => (db.close(), resolve(r.result));
      r.onerror = () => (db.close(), reject(r.error));
    };
  });
}

async function deviceKey(create: boolean): Promise<DeviceKey | null> {
  const k = await idb<DeviceKey | undefined>("readonly", (s) => s.get(ENTRY));
  if (k?.key) return k;
  if (!create) return null;
  const fresh: DeviceKey = {
    id: [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join(""),
    key: await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]),
  };
  await idb("readwrite", (s) => s.put(fresh, ENTRY));
  return fresh;
}

export function isSealed(text: string | null): boolean {
  if (!text?.trimStart().startsWith("{")) return false;
  try {
    return JSON.parse(text).format === SECRETS_FORMAT;
  } catch {
    return false;
  }
}

export async function seal(plain: string): Promise<string> {
  const dk = (await deviceKey(true))!;
  const head = { version: VERSION, alg: ALG, wrapAlg: WRAP, keyId: dk.id };
  const dataKey = crypto.getRandomValues(new Uint8Array(32));
  const nonce = crypto.getRandomValues(new Uint8Array(24));
  const wrapIv = crypto.getRandomValues(new Uint8Array(12));
  try {
    const data = xchacha20poly1305(dataKey, nonce, aad(head, "data")).encrypt(enc.encode(plain));
    const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: wrapIv, additionalData: aad(head, "key") }, dk.key, dataKey));
    const f: SealedFile = { format: SECRETS_FORMAT, ...head, wrapIv: b64(wrapIv), wrappedKey: b64(wrapped), nonce: b64(nonce), data: b64(data) };
    return JSON.stringify(f);
  } finally {
    dataKey.fill(0);
  }
}

/** Opens a sealed value. Throws when the device key is gone or the value was changed. */
export async function open(text: string): Promise<string> {
  const f = JSON.parse(text) as SealedFile;
  if (f.version > VERSION) throw new Error(`Saved credentials were written by a newer OpenPacketLab (format ${f.version}).`);
  if (f.version !== VERSION || f.alg !== ALG || f.wrapAlg !== WRAP) throw new Error("Saved credentials use an unknown format.");
  const dk = await deviceKey(false);
  if (!dk || !constantTimeEqual(dk.id, String(f.keyId))) throw new Error("The key that locked your saved credentials is gone from this browser.");
  let dataKey: Uint8Array | null = null;
  try {
    dataKey = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(f.wrapIv) as BufferSource, additionalData: aad(f, "key") as BufferSource }, dk.key, unb64(f.wrappedKey) as BufferSource));
    return dec.decode(xchacha20poly1305(dataKey, unb64(f.nonce), aad(f, "data")).decrypt(unb64(f.data)));
  } catch {
    throw new Error("Saved credentials were changed or damaged.");
  } finally {
    dataKey?.fill(0);
  }
}
