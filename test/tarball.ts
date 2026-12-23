import { gzipSync } from 'node:zlib';
import type { Bytes } from '../src/acquire/contract.ts';

export interface TarItem {
  readonly path: string;
  readonly text?: string;
  /** Tar type flag. A regular file when absent. */
  readonly type?: string;
}

function header(path: string, size: number, type: string): Buffer {
  const block = Buffer.alloc(512);
  block.write(path, 0, 100);
  block.write('0000644', 100);
  block.write(size.toString(8).padStart(11, '0'), 124);
  block.write('        ', 148);
  block.write(type, 156);
  block.write('ustar\u000000', 257);
  const sum = block.reduce((total, byte) => total + byte, 0);
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return block;
}

/** Builds the bytes of a tar archive, valid or hostile. */
export function tar(items: readonly TarItem[]): Bytes {
  const parts = items.flatMap(({ path, text = '', type = '0' }) => {
    const body = Buffer.from(text);
    const padding = Buffer.alloc((512 - (body.length % 512)) % 512);
    return [header(path, body.length, type), body, padding];
  });
  return new Uint8Array(Buffer.concat([...parts, Buffer.alloc(1024)]));
}

export function tarball(items: readonly TarItem[]): Bytes {
  return new Uint8Array(gzipSync(tar(items)));
}

/** One record of a pax extended header. */
export function paxRecord(key: string, value: string): string {
  const rest = ` ${key}=${value}\n`;
  let length = rest.length + 1;
  while (String(length).length + rest.length !== length) length += 1;
  return `${length}${rest}`;
}
