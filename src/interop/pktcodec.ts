// Reads and writes the container format of Packet Tracer files (.pkt, .pka, .pkz) from version 5 on.
// The layers, outermost first: a reversed, position-keyed XOR; Twofish in EAX mode with a fixed key;
// a length-keyed XOR; then a 4-byte big-endian size and a zlib stream holding the XML.
// Older files (before 5.0) only use the length-keyed XOR and zlib.
import { Twofish } from "./twofish";
import { eaxDecrypt, eaxEncrypt } from "./eax";

const KEY = new Uint8Array(16).fill(137);
const IV = new Uint8Array(16).fill(16);

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}
const inflate = (d: Uint8Array) => pipe(d, new DecompressionStream("deflate"));
const deflate = (d: Uint8Array) => pipe(d, new CompressionStream("deflate"));

function unwrapSizeAndInflate(d: Uint8Array) {
  if (d.length < 6) throw new Error("too short");
  return inflate(d.subarray(4));
}

function stage1(input: Uint8Array): Uint8Array {
  const n = input.length;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = input[n - 1 - i] ^ ((n - Math.imul(i, n)) & 0xff);
  return out;
}

function stage1Inverse(processed: Uint8Array): Uint8Array {
  const n = processed.length;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[n - 1 - i] = processed[i] ^ ((n - Math.imul(i, n)) & 0xff);
  return out;
}

function lengthXor(d: Uint8Array): Uint8Array {
  const n = d.length;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = d[i] ^ ((n - i) & 0xff);
  return out;
}

const text = (b: Uint8Array) => new TextDecoder("utf-8").decode(b);

/** Returns the XML inside a Packet Tracer file. */
export async function decodePacketTracer(file: Uint8Array): Promise<string> {
  const decrypted = eaxDecrypt(new Twofish(KEY), IV, stage1(file));
  if (decrypted) {
    try {
      return text(await unwrapSizeAndInflate(lengthXor(decrypted)));
    } catch {
      /* fall through */
    }
  }
  // Packet Tracer 4.x and earlier.
  try {
    return text(await unwrapSizeAndInflate(lengthXor(file)));
  } catch {
    /* fall through */
  }
  // Some tools save the XML uncompressed.
  const head = text(file.subarray(0, 200)).trimStart();
  if (head.startsWith("<?xml") || head.startsWith("<PACKETTRACER")) return text(file);
  throw new Error("This doesn't look like a Packet Tracer file, or it was saved by a version that uses a format OpenPacketLab can't read yet.");
}

/** Wraps XML in the Packet Tracer 5+ container. */
export async function encodePacketTracer(xml: string): Promise<Uint8Array> {
  const raw = new TextEncoder().encode(xml);
  const z = await deflate(raw);
  const sized = new Uint8Array(4 + z.length);
  new DataView(sized.buffer).setUint32(0, raw.length, false);
  sized.set(z, 4);
  const encrypted = eaxEncrypt(new Twofish(KEY), IV, lengthXor(sized));
  return stage1Inverse(encrypted);
}
