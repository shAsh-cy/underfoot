import type { Bytes } from '../../src/acquire/contract.ts';
import { AcquireError } from '../../src/acquire/error.ts';
import { readTar } from '../../src/acquire/tar.ts';
import { LIMITS, type Limits } from '../../src/product.ts';
import { paxRecord } from '../tarball.ts';

/** One header with every field open, so that a test can write what no tool would write. */
export interface RawItem {
  readonly name: string | Uint8Array;
  readonly body?: string;
  readonly type?: string;
  /** Text of the size field. The octal length of the body when absent. */
  readonly size?: string | Uint8Array;
  readonly link?: string;
  readonly prefix?: string;
  readonly magic?: string;
  /** Text of the checksum field. The right value when absent. */
  readonly checksum?: string;
}

const octal = (value: number, length: number): string =>
  `${value.toString(8).padStart(length - 1, '0')}\0`;

function put(block: Uint8Array, offset: number, value: string | Uint8Array): void {
  block.set(typeof value === 'string' ? Buffer.from(value, 'latin1') : value, offset);
}

function headerOf(item: RawItem, bodyLength: number): Uint8Array {
  const block = new Uint8Array(512);
  put(block, 0, typeof item.name === 'string' ? Buffer.from(item.name) : item.name);
  put(block, 100, octal(0o644, 8));
  put(block, 124, item.size ?? octal(bodyLength, 12));
  put(block, 148, '        ');
  put(block, 156, item.type ?? '0');
  put(block, 157, item.link ?? '');
  put(block, 257, item.magic ?? 'ustar\u000000');
  put(block, 345, item.prefix ?? '');
  const sum = block.reduce((total, byte) => total + byte, 0);
  put(block, 148, item.checksum ?? `${sum.toString(8).padStart(6, '0')}\0 `);
  return block;
}

/** The archive without its two empty blocks at the end. */
export function rawBlocks(items: readonly RawItem[]): Bytes {
  const parts = items.flatMap((item) => {
    const body = Buffer.from(item.body ?? '');
    return [headerOf(item, body.length), body, new Uint8Array(-body.length & 511)];
  });
  return new Uint8Array(Buffer.concat(parts));
}

export const rawTar = (items: readonly RawItem[]): Bytes =>
  new Uint8Array(Buffer.concat([rawBlocks(items), new Uint8Array(1024)]));

/** An extended header with these records in front of the next file. */
export const pax = (...records: readonly (readonly [string, string])[]): RawItem => ({
  name: 'PaxHeader',
  type: 'x',
  body: records.map(([key, value]) => paxRecord(key, value)).join(''),
});

export const file = (name: string, body = 'x'): RawItem => ({ name: `package/${name}`, body });

export function pathsIn(archive: Uint8Array, limits: Limits = LIMITS): readonly string[] {
  return [...readTar(archive, limits)].map(({ path }) => path);
}

/** The reason for which the archive is refused. `accepted` when it is not. */
export function refusal(items: readonly RawItem[]): string {
  try {
    pathsIn(rawTar(items));
    return 'accepted';
  } catch (error) {
    return error instanceof AcquireError ? `${error.code}: ${error.subject}` : String(error);
  }
}
