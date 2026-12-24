import { describe, expect, it } from 'vitest';
import { loadPair } from '../../src/acquire/pair.ts';
import { createRegistry } from '../../src/acquire/registry.ts';
import { LIMITS } from '../../src/product.ts';
import { recordedBump, recordedFetch } from './recorded.ts';

describe('a real upgrade from the lockfile to the files', () => {
  it('loads jsonwebtoken and the jws that is pinned beside it', async () => {
    const registry = createRegistry({ fetch: recordedFetch, cache: null, limits: LIMITS });
    const { before, after, dependencies, dependencyChanges } = await loadPair(
      registry,
      recordedBump(),
    );
    expect([before.version, after.version]).toEqual(['9.0.2', '9.0.3']);
    expect([...before.files.keys()].filter((file) => /^[a-z]+\.js$/.test(file)).sort()).toEqual([
      'decode.js',
      'index.js',
      'sign.js',
      'verify.js',
    ]);
    expect(dependencies.map((pair) => [pair.before.version, pair.after.version])).toEqual([
      ['3.2.2', '4.0.1'],
    ]);
    expect(dependencies[0]?.after.files.get('lib/sign-stream.js')).toContain('jwsSign');
    expect(dependencyChanges).toEqual([
      {
        name: 'jws',
        fromRange: '^3.2.2',
        toRange: '^4.0.1',
        fromVersion: '3.2.2',
        toVersion: '4.0.1',
        followed: true,
        note: null,
      },
      {
        name: 'jwa',
        fromRange: '^1.4.1',
        toRange: '^2.0.1',
        fromVersion: null,
        toVersion: null,
        followed: false,
        note: 'One level down is not followed.',
      },
    ]);
  });
});
