// EAX authenticated encryption mode (Bellare, Rogaway, Wagner) over a 128-bit block cipher.
import type { Twofish } from "./twofish";

type Cipher = Pick<Twofish, "encrypt">;

function dbl(b: Uint8Array): Uint8Array {
  const out = new Uint8Array(16);
  let carry = 0;
  for (let i = 15; i >= 0; i--) {
    out[i] = ((b[i] << 1) | carry) & 0xff;
    carry = b[i] >>> 7;
  }
  if (b[0] & 0x80) out[15] ^= 0x87;
  return out;
}

function cmac(c: Cipher, msg: Uint8Array): Uint8Array {
  const k1 = dbl(c.encrypt(new Uint8Array(16)));
  const k2 = dbl(k1);
  const n = Math.max(1, Math.ceil(msg.length / 16));
  const complete = msg.length > 0 && msg.length % 16 === 0;
  let x: Uint8Array = new Uint8Array(16);
  for (let i = 0; i < n; i++) {
    const block = new Uint8Array(16);
    const part = msg.subarray(16 * i, 16 * i + 16);
    block.set(part);
    if (i === n - 1) {
      if (complete) for (let j = 0; j < 16; j++) block[j] ^= k1[j];
      else {
        block[part.length] = 0x80;
        for (let j = 0; j < 16; j++) block[j] ^= k2[j];
      }
    }
    for (let j = 0; j < 16; j++) block[j] ^= x[j];
    x = c.encrypt(block);
  }
  return x;
}

function omac(c: Cipher, t: number, data: Uint8Array) {
  const m = new Uint8Array(16 + data.length);
  m[15] = t;
  m.set(data, 16);
  return cmac(c, m);
}

function ctr(c: Cipher, iv: Uint8Array, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length);
  const counter = iv.slice();
  for (let off = 0; off < data.length; off += 16) {
    const ks = c.encrypt(counter);
    const end = Math.min(16, data.length - off);
    for (let j = 0; j < end; j++) out[off + j] = data[off + j] ^ ks[j];
    for (let j = 15; j >= 0; j--) if (++counter[j] <= 0xff) break; else counter[j] = 0;
  }
  return out;
}

export function eaxEncrypt(c: Cipher, nonce: Uint8Array, plain: Uint8Array, header = new Uint8Array(0)): Uint8Array {
  const n = omac(c, 0, nonce);
  const h = omac(c, 1, header);
  const ct = ctr(c, n, plain);
  const t = omac(c, 2, ct);
  const out = new Uint8Array(ct.length + 16);
  out.set(ct);
  for (let j = 0; j < 16; j++) out[ct.length + j] = n[j] ^ h[j] ^ t[j];
  return out;
}

/** Decrypts ciphertext||tag. Returns null when the tag does not match. */
export function eaxDecrypt(c: Cipher, nonce: Uint8Array, data: Uint8Array, header = new Uint8Array(0)): Uint8Array | null {
  if (data.length < 16) return null;
  const ct = data.subarray(0, data.length - 16);
  const tag = data.subarray(data.length - 16);
  const n = omac(c, 0, nonce);
  const h = omac(c, 1, header);
  const t = omac(c, 2, ct);
  let diff = 0;
  for (let j = 0; j < 16; j++) diff |= (n[j] ^ h[j] ^ t[j]) ^ tag[j];
  if (diff) return null;
  return ctr(c, n, ct);
}
