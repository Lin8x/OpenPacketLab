// Twofish block cipher (Schneier et al., 1998), encryption direction only, any key size.
// Written for reading and writing Packet Tracer files; verified against the published test vectors.

const Q0T = [
  [8, 1, 7, 13, 6, 15, 3, 2, 0, 11, 5, 9, 14, 12, 10, 4],
  [14, 12, 11, 8, 1, 2, 3, 5, 15, 4, 10, 6, 7, 0, 9, 13],
  [11, 10, 5, 14, 6, 13, 9, 0, 12, 8, 15, 3, 2, 4, 7, 1],
  [13, 7, 15, 4, 1, 2, 6, 14, 9, 11, 3, 0, 8, 5, 12, 10],
];
const Q1T = [
  [2, 8, 11, 13, 15, 7, 6, 14, 3, 1, 9, 4, 0, 10, 12, 5],
  [1, 14, 2, 11, 4, 12, 3, 7, 6, 13, 10, 5, 15, 9, 0, 8],
  [4, 12, 7, 5, 1, 6, 9, 10, 0, 14, 13, 8, 2, 11, 3, 15],
  [11, 9, 5, 1, 12, 3, 13, 14, 6, 4, 7, 15, 2, 0, 8, 10],
];

const ror4 = (x: number, n: number) => ((x >>> n) | (x << (4 - n))) & 15;

function makeQ(t: number[][]): Uint8Array {
  const q = new Uint8Array(256);
  for (let x = 0; x < 256; x++) {
    const a0 = x >>> 4, b0 = x & 15;
    const a1 = a0 ^ b0, b1 = (a0 ^ ror4(b0, 1) ^ ((8 * a0) & 15)) & 15;
    const a2 = t[0][a1], b2 = t[1][b1];
    const a3 = a2 ^ b2, b3 = (a2 ^ ror4(b2, 1) ^ ((8 * a2) & 15)) & 15;
    q[x] = (t[3][b3] << 4) | t[2][a3];
  }
  return q;
}
const Q0 = makeQ(Q0T);
const Q1 = makeQ(Q1T);

function gfMul(a: number, b: number, poly: number) {
  let r = 0;
  while (b) {
    if (b & 1) r ^= a;
    a <<= 1;
    if (a & 0x100) a ^= poly;
    b >>>= 1;
  }
  return r & 0xff;
}

const MDS = [
  [0x01, 0xef, 0x5b, 0x5b],
  [0x5b, 0xef, 0xef, 0x01],
  [0xef, 0x5b, 0x01, 0xef],
  [0xef, 0x01, 0xef, 0x5b],
];
const RS = [
  [0x01, 0xa4, 0x55, 0x87, 0x5a, 0x58, 0xdb, 0x9e],
  [0xa4, 0x56, 0x82, 0xf3, 0x1e, 0xc6, 0x68, 0xe5],
  [0x02, 0xa1, 0xfc, 0xc1, 0x47, 0xae, 0x3d, 0x19],
  [0xa4, 0x55, 0x87, 0x5a, 0x58, 0xdb, 0x9e, 0x03],
];

// MDS column tables: MDSCOL[i][y] = contribution of byte y at position i, as a 32-bit word.
const MDSCOL = [0, 1, 2, 3].map((i) => {
  const t = new Uint32Array(256);
  for (let y = 0; y < 256; y++) {
    let w = 0;
    for (let r = 0; r < 4; r++) w |= gfMul(MDS[r][i], y, 0x169) << (8 * r);
    t[y] = w >>> 0;
  }
  return t;
});

const rol = (x: number, n: number) => ((x << n) | (x >>> (32 - n))) >>> 0;
const ror = (x: number, n: number) => ((x >>> n) | (x << (32 - n))) >>> 0;
const byte = (x: number, i: number) => (x >>> (8 * i)) & 0xff;

/** The keyed S-box chain of h() for byte position i (0..3), before the MDS mix. */
function sbox(i: number, y: number, L: number[]): number {
  const k = L.length;
  const b = (w: number) => byte(w, i);
  const P4 = [Q1, Q0, Q0, Q1][i], P3 = [Q1, Q1, Q0, Q0][i];
  const A = [Q0, Q1, Q0, Q1][i], B = [Q0, Q0, Q1, Q1][i], C = [Q1, Q0, Q1, Q0][i];
  if (k === 4) y = P4[y] ^ b(L[3]);
  if (k >= 3) y = P3[y] ^ b(L[2]);
  return C[B[A[y] ^ b(L[1])] ^ b(L[0])];
}

/** The h function from the spec. */
function h(x: number, L: number[]): number {
  return (MDSCOL[0][sbox(0, byte(x, 0), L)] ^ MDSCOL[1][sbox(1, byte(x, 1), L)] ^ MDSCOL[2][sbox(2, byte(x, 2), L)] ^ MDSCOL[3][sbox(3, byte(x, 3), L)]) >>> 0;
}

export class Twofish {
  private K = new Uint32Array(40);
  private S: number[];
  // Key-dependent S-boxes, precomputed: G[i][x] is the MDS-mixed output for byte x at position i.
  private G: Uint32Array[];

  constructor(key: Uint8Array) {
    const len = key.length <= 16 ? 16 : key.length <= 24 ? 24 : 32;
    const kb = new Uint8Array(len);
    kb.set(key);
    const k = len / 8;
    const words: number[] = [];
    for (let i = 0; i < 2 * k; i++) words.push((kb[4 * i] | (kb[4 * i + 1] << 8) | (kb[4 * i + 2] << 16) | (kb[4 * i + 3] << 24)) >>> 0);
    const Me = words.filter((_, i) => i % 2 === 0);
    const Mo = words.filter((_, i) => i % 2 === 1);
    const S: number[] = [];
    for (let i = 0; i < k; i++) {
      let w = 0;
      for (let r = 0; r < 4; r++) {
        let v = 0;
        for (let c = 0; c < 8; c++) v ^= gfMul(RS[r][c], kb[8 * i + c], 0x14d);
        w |= v << (8 * r);
      }
      S.push(w >>> 0);
    }
    this.S = S.reverse();
    const rho = 0x01010101;
    for (let i = 0; i < 20; i++) {
      const A = h(Math.imul(2 * i, rho) >>> 0, Me);
      const B = rol(h(Math.imul(2 * i + 1, rho) >>> 0, Mo), 8);
      this.K[2 * i] = (A + B) >>> 0;
      this.K[2 * i + 1] = rol((A + 2 * B) >>> 0, 9);
    }
    // Precompute g() as four byte tables.
    this.G = [0, 1, 2, 3].map(() => new Uint32Array(256));
    for (let x = 0; x < 256; x++) for (let i = 0; i < 4; i++) this.G[i][x] = MDSCOL[i][sbox(i, x, this.S)];
  }

  private g(x: number) {
    return (this.G[0][byte(x, 0)] ^ this.G[1][byte(x, 1)] ^ this.G[2][byte(x, 2)] ^ this.G[3][byte(x, 3)]) >>> 0;
  }

  encryptBlock(src: Uint8Array, so: number, dst: Uint8Array, d: number) {
    const K = this.K;
    const w = (i: number) => (src[so + 4 * i] | (src[so + 4 * i + 1] << 8) | (src[so + 4 * i + 2] << 16) | (src[so + 4 * i + 3] << 24)) >>> 0;
    let r0 = (w(0) ^ K[0]) >>> 0, r1 = (w(1) ^ K[1]) >>> 0, r2 = (w(2) ^ K[2]) >>> 0, r3 = (w(3) ^ K[3]) >>> 0;
    for (let r = 0; r < 16; r++) {
      const t0 = this.g(r0);
      const t1 = this.g(rol(r1, 8));
      const f0 = (t0 + t1 + K[2 * r + 8]) >>> 0;
      const f1 = (t0 + 2 * t1 + K[2 * r + 9]) >>> 0;
      const n2 = ror((r2 ^ f0) >>> 0, 1);
      const n3 = (rol(r3, 1) ^ f1) >>> 0;
      r2 = r0;
      r3 = r1;
      r0 = n2;
      r1 = n3;
    }
    const out = [r2 ^ K[4], r3 ^ K[5], r0 ^ K[6], r1 ^ K[7]];
    for (let i = 0; i < 4; i++) {
      const v = out[i] >>> 0;
      dst[d + 4 * i] = v & 0xff;
      dst[d + 4 * i + 1] = (v >>> 8) & 0xff;
      dst[d + 4 * i + 2] = (v >>> 16) & 0xff;
      dst[d + 4 * i + 3] = (v >>> 24) & 0xff;
    }
  }

  encrypt(block: Uint8Array): Uint8Array {
    const out = new Uint8Array(16);
    this.encryptBlock(block, 0, out, 0);
    return out;
  }
}
