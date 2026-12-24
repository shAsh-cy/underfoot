import { createHash } from 'node:crypto';
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Bytes } from '../../src/acquire/contract.ts';
import { createDiskCache } from '../../src/node/cache.ts';
import { LIMITS } from '../../src/product.ts';
import { temporaryFolder } from './folder.ts';

const hashOf = (bytes: Uint8Array): Buffer => createHash('sha512').update(bytes).digest();
const integrityOf = (bytes: Uint8Array): string => `sha512-${hashOf(bytes).toString('base64')}`;
const fileOf = (bytes: Uint8Array): string => `${hashOf(bytes).toString('hex')}.tgz`;
const filled = (byte: number, length = 100): Bytes => new Uint8Array(length).fill(byte);

const [A, B, C] = [filled(1), filled(2), filled(3)];

/** Makes a file look as if it was used some minutes ago. */
function age(file: string, minutes: number): void {
  const then = new Date(Date.now() - minutes * 60_000);
  utimesSync(file, then, then);
}

describe('createDiskCache', () => {
  it('gives back what was stored, also in a new process', async () => {
    const folder = path.join(temporaryFolder(), 'not', 'there', 'yet');
    await createDiskCache(folder, LIMITS).put(integrityOf(A), A);
    expect(await createDiskCache(folder, LIMITS).get(integrityOf(A))).toEqual(A);
    expect(await createDiskCache(folder, LIMITS).get(integrityOf(B))).toBeNull();
    expect(readdirSync(folder)).toEqual([fileOf(A)]);
  });

  it('keeps the files away from other users', async () => {
    const folder = path.join(temporaryFolder(), 'cache');
    await createDiskCache(folder, LIMITS).put(integrityOf(A), A);
    expect(statSync(folder).mode & 0o077).toBe(0);
    expect(statSync(path.join(folder, fileOf(A))).mode & 0o077).toBe(0);
  });

  it.each([
    '../../outside',
    'sha512-../../outside',
    `sha512-${'../'.repeat(28)}aa==`,
    'sha1-2jmj7l5rSw0yVb/vlWAYkK/YBwk=',
    `${integrityOf(A)} ${integrityOf(B)}`,
    '',
  ])('stores nothing under %j', async (integrity) => {
    const root = temporaryFolder();
    const cache = createDiskCache(path.join(root, 'cache'), LIMITS);
    await cache.put(integrity, A);
    expect(await cache.get(integrity)).toBeNull();
    const names = readdirSync(root, { recursive: true });
    expect(names.filter((name) => !/^cache(?:$|.[0-9a-f]{128}\.tgz$)/.test(String(name)))).toEqual(
      [],
    );
  });

  it('drops the tarballs that were not used for the longest time', async () => {
    const folder = temporaryFolder();
    const cache = createDiskCache(folder, { ...LIMITS, cacheBytes: 250 });
    await cache.put(integrityOf(A), A);
    await cache.put(integrityOf(B), B);
    age(path.join(folder, fileOf(A)), 20);
    age(path.join(folder, fileOf(B)), 10);
    expect(await cache.get(integrityOf(A))).toEqual(A);
    await cache.put(integrityOf(C), C);
    expect(readdirSync(folder).sort()).toEqual([fileOf(A), fileOf(C)].sort());
  });

  it('counts what earlier processes left behind', async () => {
    const folder = temporaryFolder();
    const limits = { ...LIMITS, cacheBytes: 150 };
    writeFileSync(path.join(folder, fileOf(A)), A);
    age(path.join(folder, fileOf(A)), 20);
    await createDiskCache(folder, limits).put(integrityOf(B), B);
    expect(readdirSync(folder)).toEqual([fileOf(B)]);
  });

  it('removes only its own files', async () => {
    const folder = temporaryFolder();
    const old = `${'a'.repeat(8)}-aaaa-aaaa-aaaa-${'a'.repeat(12)}.tmp`;
    const fresh = old.replaceAll('a', 'b');
    for (const name of ['notes.txt', old, fresh]) writeFileSync(path.join(folder, name), 'x');
    age(path.join(folder, 'notes.txt'), 600);
    age(path.join(folder, old), 600);
    await createDiskCache(folder, { ...LIMITS, cacheBytes: 100 }).put(integrityOf(A), A);
    expect(readdirSync(folder).sort()).toEqual([fileOf(A), fresh, 'notes.txt'].sort());
  });

  it('does not store what is larger than the whole cache', async () => {
    const folder = temporaryFolder();
    await createDiskCache(folder, { ...LIMITS, cacheBytes: 99 }).put(integrityOf(A), A);
    expect(readdirSync(folder)).toEqual([]);
  });

  it('is a miss when the file is a link, a folder or too large', async () => {
    const [root, folder] = [temporaryFolder(), temporaryFolder()];
    writeFileSync(path.join(root, 'secret'), 'x'.repeat(500));
    symlinkSync(path.join(root, 'secret'), path.join(folder, fileOf(A)));
    mkdirSync(path.join(folder, fileOf(B)));
    writeFileSync(path.join(folder, fileOf(C)), C);
    const cache = createDiskCache(folder, { ...LIMITS, compressedBytes: 99 });
    expect(await createDiskCache(folder, LIMITS).get(integrityOf(A))).toBeNull();
    for (const bytes of [A, B, C]) expect(await cache.get(integrityOf(bytes))).toBeNull();
    expect(readFileSync(path.join(root, 'secret'), 'utf8')).toHaveLength(500);
  });

  it('works without a usable folder', async () => {
    const file = path.join(temporaryFolder(), 'file');
    writeFileSync(file, 'x');
    const cache = createDiskCache(path.join(file, 'cache'), LIMITS);
    await expect(cache.put(integrityOf(A), A)).resolves.toBeUndefined();
    expect(await cache.get(integrityOf(A))).toBeNull();
  });

  it('survives many writers at the same time', async () => {
    const folder = temporaryFolder();
    const caches = Array.from({ length: 8 }, () => createDiskCache(folder, LIMITS));
    await Promise.all(caches.map((cache) => cache.put(integrityOf(A), A)));
    expect(readdirSync(folder)).toEqual([fileOf(A)]);
    expect(await caches[0]?.get(integrityOf(A))).toEqual(A);
  });
});
