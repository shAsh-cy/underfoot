import { describe, expect, it } from 'vitest';
import type { Bytes } from '../../src/acquire/contract.ts';
import { acceptedHashes, strongHashes } from '../../src/acquire/integrity.ts';
import { REGISTRY_ORIGIN } from '../../src/product.ts';
import { fakeRegistry, sha512, tarballOf } from './fake-registry.ts';

const [A, B, C] = ['sha512-A==', 'sha512-B==', 'sha512-C=='];

describe('acceptedHashes', () => {
  it.each<[string, string | null, string | null, readonly string[]]>([
    ['takes the registry when the lockfile has none', null, A, [A]],
    ['takes the lockfile when the registry has none', A, null, [A]],
    ['never takes SHA-1 alone', 'sha1-x=', null, []],
    ['falls back from SHA-1 to the registry', 'sha1-x=', A, [A]],
    ['does not count SHA-1 in the registry', null, 'sha1-x=', []],
    ['refuses two different hashes', A, B, []],
    ['takes any SHA-512 of a list', `sha1-x= ${A} ${B}`, B, [B]],
    ['takes all shared ones', `${A} ${B}`, `${B} ${A} ${C}`, [A, B]],
    ['ignores options behind a hash', `${A}?x=y`, A, [A]],
    ['has nothing to go by', null, null, []],
    ['does not take weaker hashes with other names', 'sha256-x= sha384-y= md5-z=', null, []],
  ])('%s', (_, locked, published, expected) => {
    expect(acceptedHashes(locked, published)).toEqual(expected);
  });

  it('splits at any white space', () => {
    expect(strongHashes(` ${A}\n\t${B} `)).toEqual([A, B]);
  });
});

describe('integrity of a download', () => {
  const manifest = { name: 'sample', version: '1.0.0' };
  const bytes = tarballOf(manifest);
  const published = { sample: { '1.0.0': manifest } };
  const wanted = { name: 'sample', version: '1.0.0' };
  const evil = tarballOf({ ...manifest, evil: true });
  const serveEvil = (path: string): Response | null =>
    path.endsWith('.tgz') ? new Response(evil) : null;

  it('refuses a tarball that is not the one from the lockfile', async () => {
    const registry = fakeRegistry(published, serveEvil).open();
    const integrity = sha512(bytes);
    await expect(registry.load({ ...wanted, integrity })).rejects.toMatchObject({
      code: 'integrity',
    });
  });

  it('refuses a registry that changed its mind about the hash', async () => {
    const dist = { tarball: `${REGISTRY_ORIGIN}/sample/-/sample-1.0.0.tgz` };
    const index = { versions: { '1.0.0': { dist: { ...dist, integrity: sha512(evil) } } } };
    const answer = (path: string): Response =>
      path.endsWith('.tgz') ? new Response(evil) : Response.json(index);
    const served = fakeRegistry(published, answer);
    const integrity = sha512(bytes);
    await expect(served.open().load({ ...wanted, integrity })).rejects.toMatchObject({
      code: 'integrity',
    });
    expect(served.asked).toEqual(['/sample']);
  });

  it('loads a package whose lockfile only has SHA-1 by the hash of the registry', async () => {
    const good = fakeRegistry(published).open();
    const old = { ...wanted, integrity: 'sha1-2jmj7l5rSw0yVb/vlWAYkK/YBwk=' };
    await expect(good.load(old)).resolves.toMatchObject({ version: '1.0.0' });
    const bad = fakeRegistry(published, serveEvil).open();
    await expect(bad.load(old)).rejects.toMatchObject({ code: 'integrity' });
  });

  it('loads nothing when nobody names a strong hash', async () => {
    const dist = { tarball: `${REGISTRY_ORIGIN}/sample/-/sample-1.0.0.tgz`, shasum: 'x' };
    const answer = (): Response => Response.json({ versions: { '1.0.0': { dist } } });
    const served = fakeRegistry(published, answer);
    await expect(served.open().load({ ...wanted, integrity: 'sha1-x=' })).rejects.toMatchObject({
      code: 'integrity',
    });
    expect(served.asked).toEqual(['/sample']);
  });

  it('does not believe the cache', async () => {
    const stored: Bytes[] = [];
    const cache = {
      get: async () => evil,
      put: async (_: string, given: Bytes) => void stored.push(given),
    };
    const files = await fakeRegistry(published)
      .open({ cache })
      .load({
        ...wanted,
        integrity: sha512(bytes),
      });
    expect(files.files.get('package.json')).not.toContain('evil');
    expect(stored).toEqual([bytes]);
  });
});
