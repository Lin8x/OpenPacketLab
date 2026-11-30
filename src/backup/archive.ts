// The backup file format.
//
// A plain backup is the lab itself (a .opl project file), as backups always were. A compressed or
// encrypted backup is a small JSON envelope, so it goes through every destination as text:
//
//   {
//     "format": "openpacketlab-backup", "version": 2,
//     "compression": "gzip" | "none",
//     "encryption": null | { "cipher": "AES-256-GCM", "kdf": "argon2id",
//                            "memoryKiB": 65536, "iterations": 3, "parallelism": 1,
//                            "salt": base64, "iv": base64 },
//     "sha256": hex of the lab before compression (checked after restoring),
//     "size": bytes of the lab, "created": ISO time, "app": version,
//     "data": base64 of the (compressed, then encrypted) lab
//   }
//
// Readers accept every older version: a file without "format": "openpacketlab-backup" is a plain
// lab. Newer versions than this reader knows are refused with a message to update.

export const ARCHIVE_FORMAT = "openpacketlab-backup";
export const ARCHIVE_VERSION = 2;

export interface ArchiveOptions {
  compress: boolean;
  /** Encrypts with a key derived from this password (Argon2id, then AES-256-GCM). */
  password?: string | null;
}

interface Envelope {
  format: typeof ARCHIVE_FORMAT;
  version: number;
  compression: "gzip" | "none";
  encryption: null | { cipher: "AES-256-GCM"; kdf: "argon2id"; memoryKiB: number; iterations: number; parallelism: number; salt: string; iv: string };
  sha256: string;
  size: number;
  created: string;
  app: string;
  data: string;
}

export class PasswordNeeded extends Error {
  constructor() {
    super("This backup is encrypted. Enter its password to open it.");
  }
}

const KDF = { memoryKiB: 65536, iterations: 3, parallelism: 1 };
const enc = new TextEncoder();
const dec = new TextDecoder();

function b64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function unb64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function pipe(bytes: Uint8Array, t: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(t);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function deriveKey(password: string, salt: Uint8Array, p: { memoryKiB: number; iterations: number; parallelism: number }) {
  const { argon2id } = await import("hash-wasm");
  const raw = await argon2id({ password, salt, memorySize: p.memoryKiB, iterations: p.iterations, parallelism: p.parallelism, hashLength: 32, outputType: "binary" });
  return crypto.subtle.importKey("raw", raw as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** True when the text is a compressed or encrypted backup (not a plain lab). */
export function isArchive(text: string): boolean {
  if (!text.trimStart().startsWith("{")) return false;
  const head = text.slice(0, 200);
  return head.includes(`"${ARCHIVE_FORMAT}"`);
}

export function isEncrypted(text: string): boolean {
  if (!isArchive(text)) return false;
  try {
    return !!(JSON.parse(text) as Envelope).encryption;
  } catch {
    return false;
  }
}

/** Builds a backup file. Without compression or a password, it's the lab unchanged. */
export async function pack(lab: string, o: ArchiveOptions, app = typeof __APP_VERSION__ === "undefined" ? "dev" : __APP_VERSION__): Promise<string> {
  if (!o.compress && !o.password) return lab;
  const plain = enc.encode(lab);
  let body = o.compress ? await pipe(plain, new CompressionStream("gzip")) : plain;
  let encryption: Envelope["encryption"] = null;
  if (o.password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(o.password, salt, KDF);
    // The header is authenticated too, so nobody can switch the settings without it showing.
    const aad = enc.encode(`${ARCHIVE_FORMAT}/${ARCHIVE_VERSION}/${o.compress ? "gzip" : "none"}`);
    body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, key, body as BufferSource));
    encryption = { cipher: "AES-256-GCM", kdf: "argon2id", ...KDF, salt: b64(salt), iv: b64(iv) };
  }
  const env: Envelope = {
    format: ARCHIVE_FORMAT,
    version: ARCHIVE_VERSION,
    compression: o.compress ? "gzip" : "none",
    encryption,
    sha256: await sha256(plain),
    size: plain.length,
    created: new Date().toISOString(),
    app,
    data: b64(body),
  };
  return JSON.stringify(env);
}

/** Reads any backup file back into the lab's text. Checks the checksum. */
export async function unpack(text: string, password?: string | null): Promise<string> {
  if (!isArchive(text)) return text;
  let env: Envelope;
  try {
    env = JSON.parse(text);
  } catch {
    throw new Error("This backup file is damaged (it isn't valid JSON).");
  }
  if (env.version > ARCHIVE_VERSION) throw new Error(`This backup was made by a newer OpenPacketLab (format ${env.version}). Update the app to open it.`);
  let body = unb64(env.data);
  if (env.encryption) {
    if (!password) throw new PasswordNeeded();
    const e = env.encryption;
    if (e.cipher !== "AES-256-GCM" || e.kdf !== "argon2id") throw new Error(`Unknown encryption ${e.cipher}/${e.kdf}.`);
    const key = await deriveKey(password, unb64(e.salt), e);
    const aad = enc.encode(`${ARCHIVE_FORMAT}/${env.version}/${env.compression}`);
    try {
      body = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(e.iv) as BufferSource, additionalData: aad }, key, body as BufferSource));
    } catch {
      throw new Error("Wrong password, or the backup was changed or damaged.");
    }
  }
  if (env.compression === "gzip") body = await pipe(body, new DecompressionStream("gzip"));
  else if (env.compression !== "none") throw new Error(`Unknown compression ${env.compression}.`);
  if ((await sha256(body)) !== env.sha256) throw new Error("This backup is damaged: its checksum doesn't match.");
  return dec.decode(body);
}

/** The file name for a backup: .opl for plain labs, .oplbackup for compressed or encrypted ones. */
export function archiveName(path: string, o: ArchiveOptions): string {
  if (!o.compress && !o.password) return path;
  return /\.opl$/i.test(path) ? path.replace(/\.opl$/i, ".oplbackup") : path.endsWith(".oplbackup") ? path : `${path}.oplbackup`;
}
