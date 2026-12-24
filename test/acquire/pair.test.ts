import { describe, expect, it } from 'vitest';
import type { DependencyPin, LoadedPair, PairRequest } from '../../src/acquire/contract.ts';
import { loadPair } from '../../src/acquire/pair.ts';
import { fakeRegistry, type Manifest, type Published } from './fake-registry.ts';

const top = { name: 'top', from: '1.0.0', to: '2.0.0', fromIntegrity: null, toIntegrity: null };

const pin = (name: string, from: string | null, to: string | null): DependencyPin => ({
  name,
  from,
  to,
  fromIntegrity: null,
  toIntegrity: null,
});

const plain = (...versions: readonly string[]): Readonly<Record<string, Manifest>> =>
  Object.fromEntries(versions.map((version) => [version, { version }]));

/** Publishes two versions of `top` with these manifests, and whatever else is given. */
const publish = (before: Manifest, after: Manifest, others: Published = {}): Published => ({
  ...others,
  top: { '1.0.0': before, '2.0.0': after },
});

const load = (published: Published, request: Partial<PairRequest> = {}): Promise<LoadedPair> =>
  loadPair(fakeRegistry(published).open(), { ...top, pins: null, ...request });

/** `name from>to` with the note, or `followed`. */
const lines = ({ dependencyChanges }: LoadedPair): readonly string[] =>
  dependencyChanges.map(
    ({ name, fromVersion, toVersion, followed, note }) =>
      `${name} ${fromVersion}>${toVersion} ${followed ? 'followed' : note}`,
  );

describe('loadPair without a lockfile', () => {
  it('resolves both sides of a changed range and loads them', async () => {
    const pair = await load(
      publish(
        { dependencies: { low: '^1.0.0', same: '^1.0.0' } },
        { dependencies: { low: '^2.0.0', same: '^1.0.0' } },
        { low: plain('1.0.0', '1.2.0', '2.0.0', '2.1.0') },
      ),
    );
    expect(lines(pair)).toEqual(['low 1.2.0>2.1.0 followed']);
    expect(pair.dependencies.map(({ before, after }) => [before.version, after.version])).toEqual([
      ['1.2.0', '2.1.0'],
    ]);
  });

  it('prefers the version that is tagged as latest, as npm does', async () => {
    const low = plain('1.0.0', '1.9.0', '2.0.0', '1.5.0');
    const manifests = [{ low: '^1.0.0' }, { low: '2.x' }].map((dependencies) => ({ dependencies }));
    const pair = await load(publish(manifests[0] ?? {}, manifests[1] ?? {}, { low }));
    expect(lines(pair)).toEqual(['low 1.5.0>2.0.0 followed']);
  });

  it('loads nothing twice when both ranges give the same version', async () => {
    const before = { dependencies: { low: '^1.0.0' } };
    const after = { dependencies: { low: '^1.1.0' } };
    const pair = await load(publish(before, after, { low: plain('1.1.0') }));
    expect(lines(pair)).toEqual(['low 1.1.0>1.1.0 followed']);
    expect(pair.dependencies).toEqual([]);
  });

  it.each([
    ['git', 'git+https://github.com/a/b.git', 'It does not come from the npm registry.'],
    ['a short git address', 'a/b#main', 'It does not come from the npm registry.'],
    ['another host', 'https://evil.test/a.tgz', 'It does not come from the npm registry.'],
    ['a folder', 'file:../low', 'It does not come from the npm registry.'],
    ['a workspace', 'workspace:*', 'It does not come from the npm registry.'],
    ['a bad alias', 'npm:../../etc@1', 'It does not come from the npm registry.'],
    ['no matching version', '^9.0.0', 'No published version matches its range.'],
    ['a range that is none', 'not a range', 'No published version matches its range.'],
  ])('notes %s and still gives the pair', async (_, range, note) => {
    const before = { dependencies: { low: '^1.0.0' } };
    const served = fakeRegistry(
      publish(before, { dependencies: { low: range } }, { low: plain('1.0.0') }),
    );
    const pair = await loadPair(served.open(), { ...top, pins: null });
    expect(pair.dependencyChanges).toMatchObject([{ name: 'low', followed: false, note }]);
    expect(served.asked.filter((path) => path.includes('evil'))).toEqual([]);
  });

  it('notes what was added, removed, optional or unknown', async () => {
    const before = { dependencies: { gone: '1', lost: '1' }, optionalDependencies: { bin: '1' } };
    const after = { dependencies: { fresh: '1', lost: '2' }, optionalDependencies: { bin: '2' } };
    expect(lines(await load(publish(before, after)))).toEqual([
      'bin null>null Optional packages are not followed.',
      'fresh null>null Only the new version depends on it.',
      'gone null>null The new version no longer depends on it.',
      'lost null>null It is not in the npm registry.',
    ]);
  });

  it('follows an alias under the name that the code uses', async () => {
    const before = { dependencies: { low: 'npm:real@^1.0.0' } };
    const after = { dependencies: { low: 'npm:@scope/other@2' } };
    const others = { real: plain('1.0.0'), '@scope/other': plain('2.0.0') };
    const pair = await load(publish(before, after, others));
    expect(lines(pair)).toEqual(['low 1.0.0>2.0.0 followed']);
    expect(pair.dependencies.map((one) => [one.before.name, one.after.name])).toEqual([
      ['low', 'low'],
    ]);
  });

  it('names what changed one level down', async () => {
    const low = {
      '1.0.0': { dependencies: { deep: '^1.0.0', same: '1' } },
      '2.0.0': { dependencies: { deep: '^2.0.0', same: '1' } },
    };
    const manifests = ['1.0.0', '2.0.0'].map((range) => ({ dependencies: { low: range } }));
    const pair = await load(publish(manifests[0] ?? {}, manifests[1] ?? {}, { low }));
    expect(lines(pair)).toEqual([
      'low 1.0.0>2.0.0 followed',
      'deep null>null One level down is not followed.',
    ]);
  });

  it('does not follow without an end', async () => {
    const names = Array.from({ length: 120 }, (_, index) => `d${String(index).padStart(3, '0')}`);
    const all = (range: string): Manifest => ({
      dependencies: Object.fromEntries(names.map((name) => [name, range])),
    });
    const others = Object.fromEntries(names.map((name) => [name, plain('1.0.0', '2.0.0')]));
    const pair = await load(publish(all('1.0.0'), all('2.0.0'), others));
    expect(pair.dependencies).toHaveLength(96);
    expect(lines(pair).at(-1)).toBe(
      'd119 null>null Too many dependencies changed to follow them all.',
    );
  });
});

describe('loadPair with a lockfile that holds one side', () => {
  const locked = (version: string) => new Map([['low', { version, integrity: null }]]);
  const low = plain('1.0.0', '1.2.0', '2.0.0', '2.1.0');
  const [old, next] = ['^1.0.0', '^2.0.0'].map((range) => ({ dependencies: { low: range } }));
  const moved = publish(old ?? {}, next ?? {}, { low });

  it.each([
    ['what is installed now is the old side', '1.0.0', 'low 1.0.0>2.1.0 followed'],
    ['what is installed now is the new side', '2.0.0', 'low 1.2.0>2.0.0 followed'],
    ['what is installed fits neither side', '3.0.0', 'low 1.2.0>2.1.0 followed'],
  ])('knows when %s', async (_, version, line) => {
    expect(lines(await load(moved, { locked: locked(version) }))).toEqual([line]);
  });

  it('keeps a version that fits both ranges', async () => {
    const after = { dependencies: { low: '>=1.0.0' } };
    const pair = await load(publish(old ?? {}, after, { low }), { locked: locked('1.0.0') });
    expect(lines(pair)).toEqual(['low 1.0.0>1.0.0 followed']);
    expect(pair.dependencies).toEqual([]);
  });

  it('checks the hash that the lockfile holds', async () => {
    const wrong = new Map([['low', { version: '1.0.0', integrity: 'sha512-AAAA' }]]);
    expect(lines(await load(moved, { locked: wrong }))).toEqual([
      'low 1.0.0>2.1.0 Its content does not match the expected hash.',
    ]);
  });

  it('lets the versions that a reader names win', async () => {
    const request = { pins: [pin('low', '1.2.0', '2.0.0')], locked: locked('1.0.0') };
    expect(lines(await load(moved, request))).toEqual(['low 1.2.0>2.0.0 followed']);
  });

  it('leaves a dependency alone whose range did not change', async () => {
    const same = publish(old ?? {}, old ?? {}, { low });
    expect(lines(await load(same, { locked: locked('1.0.0') }))).toEqual([]);
  });
});

describe('loadPair with pins', () => {
  const same = { dependencies: { low: '^1.0.0' } };

  it('compares the dependency when the package itself did not move', async () => {
    const pins = [pin('low', '1.0.0', '1.1.0'), pin('other', '1.0.0', '1.0.0')];
    const published = publish(same, same, { low: plain('1.0.0', '1.1.0', '1.2.0') });
    const served = fakeRegistry(published);
    const pair = await loadPair(served.open(), { ...top, to: '1.0.0', pins });
    expect(lines(pair)).toEqual(['low 1.0.0>1.1.0 followed']);
    expect(pair.before).toBe(pair.after);
    expect(served.asked.filter((path) => path.startsWith('/top/-/'))).toHaveLength(1);
  });

  it('does not guess a version that no pin names', async () => {
    const after = { dependencies: { low: '^2.0.0' } };
    const published = publish(same, after, { low: plain('1.0.0', '2.0.0') });
    expect(lines(await load(published, { pins: [] }))).toEqual([
      'low null>null No version from the npm registry is known for it.',
    ]);
    expect(lines(await load(published, { pins: [pin('low', '1.0.0', null)] }))).toEqual([
      'low 1.0.0>null No version from the npm registry is known for it.',
    ]);
  });

  it('turns a hash that does not match into a note', async () => {
    const pins = [{ ...pin('low', '1.0.0', '1.1.0'), toIntegrity: 'sha512-AAAA' }];
    const published = publish(same, same, { low: plain('1.0.0', '1.1.0') });
    expect(lines(await load(published, { pins }))).toEqual([
      'low 1.0.0>1.1.0 Its content does not match the expected hash.',
    ]);
  });

  it('is cancelled as a whole', async () => {
    const control = new AbortController();
    const served = fakeRegistry(publish(same, same, { low: plain('1.0.0', '1.1.0') }), (path) => {
      if (path === '/low') control.abort();
      return null;
    });
    const pins = [pin('low', '1.0.0', '1.1.0')];
    const request = { ...top, pins, signal: control.signal };
    await expect(loadPair(served.open(), request)).rejects.toMatchObject({ code: 'cancelled' });
  });
});
