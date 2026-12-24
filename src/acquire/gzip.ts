import type { Limits } from '../product.ts';
import type { Bytes } from './contract.ts';
import { AcquireError } from './error.ts';

/** Two marker bytes and the number of the deflate method. */
const MAGIC = [0x1f, 0x8b, 8];
const FIXED_HEADER = 10;
const TRAILER = 8;
const FLAG_CHECKSUM = 2;
const FLAG_EXTRA = 4;
const FLAG_NAME = 8;
const FLAG_COMMENT = 16;
const FLAGS_RESERVED = 0xe0;

const damaged = (): AcquireError => new AcquireError('archive', 'gzip');

function afterText(bytes: Bytes, start: number): number {
  const end = bytes.indexOf(0, start);
  if (end === -1) throw damaged();
  return end + 1;
}

/** Where the compressed data starts, after the optional fields of the header. */
function headerLength(bytes: Bytes): number {
  const flags = bytes[3] ?? FLAGS_RESERVED;
  if (!MAGIC.every((byte, index) => bytes[index] === byte)) throw damaged();
  if ((flags & FLAGS_RESERVED) !== 0) throw damaged();
  let offset = FIXED_HEADER;
  if (flags & FLAG_EXTRA) offset += 2 + (bytes[offset] ?? 0) + (bytes[offset + 1] ?? 0) * 256;
  if (flags & FLAG_NAME) offset = afterText(bytes, offset);
  if (flags & FLAG_COMMENT) offset = afterText(bytes, offset);
  return flags & FLAG_CHECKSUM ? offset + 2 : offset;
}

/** Inflates raw deflate data. Hands every piece on, so that a bomb stops at the limit. */
async function inflate(deflated: Bytes, take: (piece: Uint8Array) => void): Promise<void> {
  const stream = new Blob([deflated]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw damaged();
    });
    if (done) return;
    try {
      take(value);
    } catch (error) {
      await reader.cancel();
      throw error;
    }
  }
}

async function inflates(deflated: Bytes): Promise<boolean> {
  try {
    await inflate(deflated, () => {});
    return true;
  } catch {
    return false;
  }
}

/** An empty deflate stream and one byte that does not belong to it. */
const EMPTY_AND_JUNK = new Uint8Array([3, 0, 0]);

/**
 * Whether the data ends with the last byte. Node 22 ignores what follows the end of a deflate
 * stream, later versions and browsers refuse it. Where junk is ignored, a stream that still
 * inflates without its last byte had junk behind it.
 */
async function endsExactly(deflated: Bytes): Promise<boolean> {
  if (!(await inflates(EMPTY_AND_JUNK))) return true;
  return !(await inflates(deflated.subarray(0, -1)));
}

function join(pieces: readonly Uint8Array[], total: number): Bytes {
  const all = new Uint8Array(total);
  let offset = 0;
  for (const piece of pieces) {
    all.set(piece, offset);
    offset += piece.length;
  }
  return all;
}

/**
 * Unpacks a gzip file with exactly one member and nothing behind it. The frame is read here and
 * not by the runtime, because runtimes disagree about several members and about trailing bytes,
 * and an archive that reads differently in two places is a way to hide code.
 */
export async function gunzip(bytes: Bytes, limits: Limits): Promise<Bytes> {
  if (bytes.length > limits.compressedBytes) throw new AcquireError('over_limit', 'compressed');
  const start = headerLength(bytes);
  const end = bytes.length - TRAILER;
  if (end <= start) throw damaged();
  const deflated = bytes.subarray(start, end);
  const most = Math.min(limits.unpackedBytes, bytes.length * limits.compressionRatio);
  const pieces: Uint8Array[] = [];
  let total = 0;
  await inflate(deflated, (piece) => {
    total += piece.length;
    if (total > most) throw new AcquireError('over_limit', 'unpacked');
    pieces.push(piece);
  });
  const claimed = new DataView(bytes.buffer, bytes.byteOffset + end + 4, 4).getUint32(0, true);
  if (claimed !== total || !(await endsExactly(deflated))) throw damaged();
  return join(pieces, total);
}
