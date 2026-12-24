import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { diskCache, inParallel, pinnedRegistry, tarballUrl } from '../../bench/registry.ts';
import type { FetchLike } from '../../src/acquire/contract.ts';
import { tarball } from '../tarball.ts';

const bytes = tarball([
  { path: 'package/package.json', text: '{"name":"sample","version":"1.0.0"}' },
  { path: 'package/index.js', text: 'exports.a = 1;' },
]);
const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
const pin = { name: '@scope/sample', version: '1.0.0', integrity };

describe('the pinned registry', () => {
  let folder = '';
  let asked: string[] = [];
  const serve =
    (body: Uint8Array<ArrayBuffer>): FetchLike =>
    async (url) => {
      asked.push(url);
      return new Response(body);
    };

  beforeEach(() => {
    asked = [];
    folder = mkdtempSync(path.join(tmpdir(), 'bench-registry-'));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it('downloads a tarball once and reads it from the disk afterwards', async () => {
    const first = await pinnedRegistry([pin], folder, serve(bytes)).load(pin);
    const second = await pinnedRegistry([pin], folder, serve(bytes)).load(pin);
    expect(first.files.get('index.js')).toBe('exports.a = 1;');
    expect(second).toEqual(first);
    expect(asked).toEqual(['https://registry.npmjs.org/@scope/sample/-/sample-1.0.0.tgz']);
    expect(readdirSync(folder)).toHaveLength(1);
  });

  it('refuses bytes that do not have the pinned hash and keeps none of them', async () => {
    const other = tarball([{ path: 'package/index.js', text: 'other' }]);
    await expect(pinnedRegistry([pin], folder, serve(other)).load(pin)).rejects.toThrow();
    expect(readdirSync(folder)).toEqual([]);
  });

  it('knows only what is pinned', async () => {
    const registry = pinnedRegistry([pin], folder, serve(bytes));
    const load = (name: string, version: string) => registry.load({ name, version, integrity });
    await expect(load('@scope/sample', '2.0.0')).rejects.toThrow();
    await expect(load('elsewhere', '1.0.0')).rejects.toThrow();
    expect(asked).toEqual([]);
  });

  it('has nothing in an empty cache', async () => {
    expect(await diskCache(folder).get(integrity)).toBeNull();
  });
});

describe('small helpers of the registry', () => {
  it('writes the address of a tarball with and without a scope', () => {
    expect(tarballUrl('picomatch', '4.0.7')).toMatch(/\/picomatch\/-\/picomatch-4\.0\.7\.tgz$/);
    expect(tarballUrl('@a/b', '1.0.0')).toMatch(/\/@a\/b\/-\/b-1\.0\.0\.tgz$/);
  });

  it('keeps the order of the items and never runs more jobs than asked', async () => {
    let [open, most] = [0, 0];
    const results = await inParallel([5, 1, 3, 2, 4], 2, async (item) => {
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, item));
      open -= 1;
      return item * 10;
    });
    expect(results).toEqual([50, 10, 30, 20, 40]);
    expect(most).toBe(2);
  });
});
