import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Bytes, FetchLike } from '../../src/acquire/contract.ts';
import { loadPair } from '../../src/acquire/pair.ts';
import { createRegistry } from '../../src/acquire/registry.ts';
import { LIMITS, REGISTRY_ORIGIN } from '../../src/product.ts';
import { tarball } from '../tarball.ts';

const bytesOf = (version: string, ranges: Record<string, string>): Bytes =>
  tarball([
    { path: 'package/package.json', text: JSON.stringify({ version, dependencies: ranges }) },
    { path: 'package/index.js', text: `module.exports = '${version}';` },
  ]);

const integrityOf = (bytes: Bytes): string =>
  `sha512-${createHash('sha512').update(bytes).digest('base64')}`;

interface Served {
  readonly fetch: FetchLike;
  readonly urls: string[];
}

/** Serves two versions of `sample` and of `low`, and nothing else. */
function serve(change: (url: string) => Response | null = () => null): Served {
  const urls: string[] = [];
  const tarballs = new Map<string, Bytes>();
  const indexes = new Map<string, unknown>();
  for (const name of ['sample', 'low']) {
    const versions: Record<string, unknown> = {};
    for (const version of ['1.0.0', '1.0.1']) {
      const bytes = bytesOf(version, name === 'sample' ? { low: `^${version}` } : {});
      const url = `${REGISTRY_ORIGIN}/${name}/-/${name}-${version}.tgz`;
      tarballs.set(url, bytes);
      versions[version] = { dist: { tarball: url, integrity: integrityOf(bytes) } };
    }
    indexes.set(`${REGISTRY_ORIGIN}/${name}`, { versions, 'dist-tags': { latest: '1.0.1' } });
  }
  const answer: FetchLike = async (url) => {
    urls.push(url);
    const changed = change(url);
    if (changed !== null) return changed;
    const bytes = tarballs.get(url);
    if (bytes !== undefined) return new Response(bytes);
    const index = indexes.get(url);
    return index === undefined ? new Response('', { status: 404 }) : Response.json(index);
  };
  return { fetch: answer, urls };
}

const registryFor = ({ fetch }: Served) => createRegistry({ fetch, cache: null, limits: LIMITS });
const wanted = { name: 'sample', version: '1.0.0', integrity: null };

describe('registry', () => {
  it('loads a version and asks for the metadata once', async () => {
    const served = serve();
    const registry = registryFor(served);
    const files = await registry.load(wanted);
    await registry.load({ ...wanted, version: '1.0.1' });
    expect(files.files.get('index.js')).toContain('1.0.0');
    expect(served.urls.filter((url) => url === `${REGISTRY_ORIGIN}/sample`)).toHaveLength(1);
  });

  it.each([
    ['unknown_package', { ...wanted, name: 'missing' }],
    ['unknown_version', { ...wanted, version: '9.9.9' }],
    ['bad_name', { ...wanted, name: '../sample' }],
    ['integrity', { ...wanted, integrity: 'sha512-AAAA' }],
  ])('fails with %s', async (code, request) => {
    await expect(registryFor(serve()).load(request)).rejects.toMatchObject({ code });
  });

  it('never fetches a tarball from another host', async () => {
    const dist = { tarball: 'https://evil.test/a.tgz', integrity: 'sha512-AAAA' };
    const served = serve(() => Response.json({ versions: { '1.0.0': { dist } } }));
    await expect(registryFor(served).load(wanted)).rejects.toMatchObject({ code: 'registry' });
    expect(served.urls.filter((url) => url.includes('evil'))).toEqual([]);
  });

  it('turns a network failure into offline and a server error into registry', async () => {
    const down: FetchLike = () => Promise.reject(new TypeError('failed'));
    const offline = createRegistry({ fetch: down, cache: null, limits: LIMITS });
    await expect(offline.load(wanted)).rejects.toMatchObject({ code: 'offline' });
    const broken = serve(() => new Response('', { status: 500 }));
    await expect(registryFor(broken).load(wanted)).rejects.toMatchObject({ code: 'registry' });
  });

  it('uses the cache only when its bytes match', async () => {
    const good = bytesOf('1.0.0', { low: '^1.0.0' });
    const stored = new Map([[integrityOf(good), new Uint8Array([1])]]);
    const cache = {
      get: async (key: string) => stored.get(key) ?? null,
      put: async (key: string, bytes: Bytes) => void stored.set(key, bytes),
    };
    const served = serve();
    await createRegistry({ fetch: served.fetch, cache, limits: LIMITS }).load(wanted);
    expect(stored.get(integrityOf(good))).toEqual(good);
    const second = serve();
    await createRegistry({ fetch: second.fetch, cache, limits: LIMITS }).load(wanted);
    expect(second.urls).toHaveLength(1);
  });
});

describe('loadPair', () => {
  it('loads both versions and the pinned dependency that moved', async () => {
    const pins = [
      { name: 'low', from: '1.0.0', to: '1.0.1', fromIntegrity: null, toIntegrity: null },
      { name: 'same', from: '1.0.0', to: '1.0.0', fromIntegrity: null, toIntegrity: null },
    ];
    const pair = await loadPair(registryFor(serve()), {
      name: 'sample',
      from: '1.0.0',
      to: '1.0.1',
      fromIntegrity: null,
      toIntegrity: null,
      pins,
    });
    expect([pair.before.version, pair.after.version]).toEqual(['1.0.0', '1.0.1']);
    expect(pair.dependencies).toHaveLength(1);
    expect(pair.dependencyChanges).toEqual([
      {
        name: 'low',
        fromRange: '^1.0.0',
        toRange: '^1.0.1',
        fromVersion: '1.0.0',
        toVersion: '1.0.1',
        followed: true,
        note: null,
      },
    ]);
  });
});
