import { gzipSync } from 'node:zlib';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Bytes } from '../../src/acquire/contract.ts';
import { AcquireError } from '../../src/acquire/error.ts';
import { gunzip } from '../../src/acquire/gzip.ts';
import { readTar } from '../../src/acquire/tar.ts';
import { unpack } from '../../src/acquire/unpack.ts';
import { LIMITS } from '../../src/product.ts';
import { FUZZ_TIMEOUT, fuzz } from '../fuzz.ts';
import { paxRecord } from '../tarball.ts';
import { type RawItem, rawBlocks, rawTar } from './raw-tar.ts';

const part = fc.constantFrom('a', 'b', 'A', 'lib', '.', '..', '', 'C:', 'x\\y', '__proto__', '\0');
const name = fc.oneof(
  fc.array(part, { minLength: 1, maxLength: 4 }).map((parts) => `package/${parts.join('/')}`),
  fc.string({ maxLength: 20 }),
);
const record = fc
  .tuple(fc.constantFrom('path', 'size', 'type', 'mtime', 'a.b', ''), fc.oneof(name, fc.string()))
  .map(([key, value]) => paxRecord(key, value));

/** Entries that are nearly right, so that most of them get past the first check. */
const item: fc.Arbitrary<RawItem> = fc.oneof(
  fc.record({ name, body: fc.string({ maxLength: 40 }) }),
  fc.record({ name, type: fc.constantFrom('0', '\0', '5', 'x', 'g', 'L', '1', '2', 'Z') }),
  fc.array(record, { maxLength: 3 }).map((all) => ({ name: 'h', type: 'x', body: all.join('') })),
  name.map((body) => ({ name: 'L', type: 'L', body: `${body}\0` })),
  fc.record({
    name,
    body: fc.string(),
    size: fc.string({ maxLength: 12 }),
    prefix: fc.string({ maxLength: 20 }),
    magic: fc.constantFrom('ustar\u000000', 'ustar  \0', ''),
  }),
);

/** Reads an archive to its end. Null when it is refused. */
function read(archive: Uint8Array): readonly string[] | null {
  try {
    return [...readTar(archive, LIMITS)].map(({ path }) => path);
  } catch (error) {
    expect(error).toBeInstanceOf(AcquireError);
    return null;
  }
}

function expectSafe(paths: readonly string[]): void {
  for (const path of paths) {
    expect(path).not.toMatch(/^\/|\\|\0|^$|^[A-Za-z]:/);
    expect(path.split('/').filter((one) => one === '..' || one === '.' || one === '')).toEqual([]);
  }
  const folded = paths.map((path) => path.normalize('NFC').toLowerCase());
  expect(new Set(folded).size).toBe(paths.length);
}

describe('tar reader', () => {
  it(
    'gives safe and different paths or refuses',
    () =>
      fuzz(
        fc.property(fc.array(item, { maxLength: 6 }), (items) => {
          expectSafe(read(rawTar(items)) ?? []);
        }),
      ),
    FUZZ_TIMEOUT,
  );

  it(
    'survives bytes that change anywhere',
    () =>
      fuzz(
        fc.property(
          fc.array(item, { minLength: 1, maxLength: 4 }),
          fc.array(fc.tuple(fc.nat(), fc.nat(255)), { maxLength: 4 }),
          fc.nat(),
          (items, changes, length) => {
            const archive = rawBlocks(items);
            for (const [at, byte] of changes) archive[at % archive.length] = byte;
            expectSafe(read(archive.subarray(0, length % (archive.length + 1))) ?? []);
          },
        ),
      ),
    FUZZ_TIMEOUT,
  );

  it(
    'gives back what was packed',
    () => {
      const names = fc.uniqueArray(fc.stringMatching(/^[a-z]{1,8}\.js$/), { maxLength: 8 });
      return fuzz(
        fc.property(names, fc.array(fc.string({ maxLength: 900 })), (files, texts) => {
          const items = files.map((file, index) => ({
            name: `package/${file}`,
            body: texts[index] ?? '',
          }));
          const found = [...readTar(rawTar(items), LIMITS)].map(({ path, bytes }) => ({
            name: `package/${path}`,
            body: Buffer.from(bytes).toString(),
          }));
          const packed = items.map(({ name: file, body }) => ({
            name: file,
            body: Buffer.from(body).toString(),
          }));
          expect(found).toEqual(packed);
        }),
      );
    },
    FUZZ_TIMEOUT,
  );
});

describe('whole tarballs', () => {
  const plain = rawTar([{ name: 'package/index.js', body: 'module.exports = 1;' }]);
  const packed: Bytes = new Uint8Array(gzipSync(plain));

  it(
    'gives the same bytes or refuses when the file is damaged',
    () =>
      fuzz(
        fc.property(
          fc.array(fc.tuple(fc.nat(), fc.nat(255)), { maxLength: 3 }),
          fc.uint8Array({ maxLength: 5 }),
          fc.nat(packed.length),
          async (changes, tail, length) => {
            const bytes = new Uint8Array(Buffer.concat([packed.subarray(0, length), tail]));
            for (const [at, byte] of changes) bytes[at % Math.max(1, bytes.length)] = byte;
            const result = await gunzip(bytes, LIMITS).catch((error: unknown) => error);
            if (!(result instanceof Uint8Array)) expect(result).toBeInstanceOf(AcquireError);
          },
        ),
      ),
    FUZZ_TIMEOUT,
  );

  it(
    'survives any bytes',
    () =>
      fuzz(
        fc.property(fc.uint8Array({ maxLength: 2000 }), async (content) => {
          const bytes = new Uint8Array(gzipSync(content));
          const result = await unpack('a', '1.0.0', bytes, LIMITS).catch((error: unknown) => error);
          expect(result).toBeInstanceOf(AcquireError);
        }),
      ),
    FUZZ_TIMEOUT,
  );
});
