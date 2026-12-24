import { createGzip, deflateRawSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Bytes } from '../../src/acquire/contract.ts';
import { gunzip } from '../../src/acquire/gzip.ts';
import { unpack } from '../../src/acquire/unpack.ts';
import { LIMITS, type Limits } from '../../src/product.ts';
import { tar, tarball } from '../tarball.ts';
import { rawTar } from './raw-tar.ts';

const bytesOf = (...parts: readonly Uint8Array[]): Bytes => new Uint8Array(Buffer.concat(parts));
const zip = (content: Uint8Array | string): Bytes => bytesOf(gzipSync(content));

const read = (archive: Bytes, limits: Partial<Limits> = {}): Promise<unknown> =>
  unpack('sample', '1.0.0', archive, { ...LIMITS, ...limits });

const good = tarball([{ path: 'package/index.js', text: 'module.exports = 1;' }]);
const damaged = { code: 'archive', subject: 'gzip' };

/** A gzip file with optional header fields, which no npm client writes but which are valid. */
function withFields(flags: number, fields: string): Bytes {
  const plain = zip(tar([{ path: 'package/a.js', text: 'a' }]));
  plain[3] = flags;
  return bytesOf(plain.subarray(0, 10), Buffer.from(fields, 'latin1'), plain.subarray(10));
}

describe('gunzip', () => {
  it.each<[string, Bytes]>([
    ['nothing', new Uint8Array(0)],
    ['a file cut off in the header', good.slice(0, 7)],
    ['a file cut off in the data', good.slice(0, good.length / 2)],
    ['a file without its last byte', good.slice(0, -1)],
    ['two members', bytesOf(good, good)],
    ['an empty member behind it', bytesOf(good, zip(''))],
    ['one byte behind it', bytesOf(good, new Uint8Array([1]))],
    ['one NUL behind it', bytesOf(good, new Uint8Array([0]))],
    ['junk between data and trailer', bytesOf(good.slice(0, -8), good.slice(-9))],
    ['another method than deflate', bytesOf(good).with(2, 7)],
    ['reserved flags', bytesOf(good).with(3, 0x20)],
    ['a name without an end', bytesOf(good.slice(0, 3), new Uint8Array([8, 1, 1, 1, 1, 1, 1, 1]))],
    ['an extra field that is cut off', new Uint8Array([0x1f, 0x8b, 8, 4, 0, 0, 0, 0, 0, 0, 1])],
    ['a tar file that is not compressed', tar([{ path: 'package/a.js' }])],
  ])('refuses %s', async (_, archive) => {
    await expect(read(archive)).rejects.toMatchObject(damaged);
  });

  it('refuses a length in the trailer that is not the length of the data', async () => {
    const wrong = good.with(good.length - 4, (good.at(-4) ?? 0) ^ 1);
    await expect(read(wrong)).rejects.toMatchObject(damaged);
  });

  it.each([
    ['a file name', 8, 'package.tar\0'],
    ['a comment', 16, 'hello\0'],
    ['an extra field', 4, '\u0003\0abc'],
    ['a header checksum', 2, 'ab'],
    ['all of them', 30, '\u0003\0abcname\0comment\0ab'],
  ])('reads a header with %s', async (_, flags, fields) => {
    await expect(read(withFields(flags, fields))).resolves.toMatchObject({ refused: [] });
  });

  it('gives back exactly the bytes, also from a view into a larger buffer', async () => {
    const content = new Uint8Array(100_000).map((_, index) => (index * 7919) >> 3);
    const larger = bytesOf(new Uint8Array(13), zip(content), new Uint8Array(13));
    const view = larger.subarray(13, larger.length - 13);
    expect(await gunzip(view, LIMITS)).toEqual(content);
  });
});

/** Zeros, compressed in pieces so that the test does not need the memory either. */
async function bomb(megabytes: number): Promise<Bytes> {
  const stream = createGzip({ level: 9 });
  const pieces: Uint8Array[] = [];
  stream.on('data', (piece: Uint8Array) => pieces.push(piece));
  const piece = new Uint8Array(1024 * 1024);
  for (let index = 0; index < megabytes; index += 1) {
    if (!stream.write(piece)) await new Promise((resolve) => stream.once('drain', resolve));
  }
  await new Promise((resolve) => stream.end(resolve));
  return bytesOf(...pieces);
}

describe('limits', () => {
  it('stops a bomb long before it is unpacked', async () => {
    const small = await bomb(400);
    expect(small.length).toBeLessThan(500_000);
    const before = process.memoryUsage().arrayBuffers;
    await expect(read(small)).rejects.toMatchObject({ code: 'over_limit', subject: 'unpacked' });
    expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(100 * 1024 * 1024);
  });

  it('stops at the unpacked size when the ratio is small', async () => {
    const text = Array.from({ length: 20_000 }, (_, index) => index ** 3).join('');
    const archive = tarball([{ path: 'package/a.js', text }]);
    const limits = { unpackedBytes: text.length };
    await expect(read(archive, limits)).rejects.toMatchObject({ subject: 'unpacked' });
    await expect(read(archive, { unpackedBytes: text.length + 4096 })).resolves.toBeDefined();
  });

  it('refuses too many bytes before it looks at them', async () => {
    const limits = { compressedBytes: good.length - 1 };
    await expect(read(good, limits)).rejects.toMatchObject({ subject: 'compressed' });
    await expect(read(good, { compressedBytes: good.length })).resolves.toBeDefined();
  });

  it('refuses 20,001 tiny files and reads 20,000', async () => {
    const items = Array.from({ length: LIMITS.files + 1 }, (_, index) => ({
      name: `package/${index}.js`,
    }));
    // Stored without compression, because the headers alone would go over the ratio.
    const pack = (count: number): Bytes =>
      bytesOf(gzipSync(rawTar(items.slice(0, count)), { level: 0 }));
    await expect(read(pack(LIMITS.files + 1))).rejects.toMatchObject({ subject: 'files' });
    const files = await unpack('sample', '1.0.0', pack(LIMITS.files), LIMITS);
    expect(files.files.size).toBe(LIMITS.files);
  });

  it('counts folders that are only implied by names', async () => {
    const deep = Array.from({ length: 30 }, (_, index) => ({
      path: `package/${index}/a/b/c/d.js`,
    }));
    await expect(read(tarball(deep), { files: 100 })).rejects.toMatchObject({ subject: 'folders' });
  });

  it('refuses a package whose manifest is too large to read', async () => {
    const text = JSON.stringify({ dependencies: { a: 'x'.repeat(100) } });
    const archive = tarball([{ path: 'package/package.json', text }]);
    await expect(read(archive, { parsedFileBytes: 50 })).rejects.toMatchObject({
      code: 'over_limit',
      subject: 'package.json',
    });
  });
});

describe('archives without files', () => {
  it.each<[string, Bytes]>([
    ['an empty tar', new Uint8Array(1024)],
    ['no blocks at all', new Uint8Array(0)],
    [
      'only folders',
      tar([
        { path: 'package/', type: '5' },
        { path: 'package/a/', type: '5' },
      ]),
    ],
  ])('refuses %s', async (_, archive) => {
    await expect(read(zip(archive))).rejects.toMatchObject({ code: 'archive', subject: 'empty' });
  });

  it('refuses an empty deflate stream with a wrong frame', async () => {
    const frame = bytesOf(good.slice(0, 10), deflateRawSync(''), new Uint8Array(7));
    await expect(read(frame)).rejects.toMatchObject(damaged);
  });
});
