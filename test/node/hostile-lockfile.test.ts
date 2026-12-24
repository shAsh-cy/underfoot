import { describe, expect, it } from 'vitest';
import { diffLockfile } from '../../src/node/lockfile.ts';
import { LIMITS, REGISTRY_ORIGIN } from '../../src/product.ts';
import { bumpLines, diffNpm, lockOf, npmLock, skippedLines } from './locks.ts';

const HASH = (letter: string): string => `sha512-${letter.repeat(86)}==`;
const address = (name: string, version: string): string =>
  `${REGISTRY_ORIGIN}/${name}/-/${name}-${version}.tgz`;

/** Moves `a` from a good entry to this one. */
const move = (after: object, before: object = { version: '1.0.0' }): readonly string[] => {
  const diff = diffNpm({ 'node_modules/a': before }, { 'node_modules/a': after });
  return [...bumpLines(diff), ...skippedLines(diff)];
};

const pnpm = (a: string, more = ''): string =>
  [
    "lockfileVersion: '9.0'",
    `importers: {.: {dependencies: {a: {specifier: '*', version: ${a}}}}}`,
    `packages: {'a@${a}': {resolution: {integrity: ${HASH('A')}${more}}}}`,
    `snapshots: {'a@${a}': {}}`,
    '',
  ].join('\n');

describe('addresses in a lockfile', () => {
  it.each<[string, string, string]>([
    ['another host', 'https://evil.test/a/-/a-2.0.0.tgz', 'another host'],
    ['a host that looks similar', `${REGISTRY_ORIGIN}.evil.test/a/-/a-2.0.0.tgz`, 'another host'],
    ['a user name in front', 'https://registry.npmjs.org@example.com/a.tgz', 'another host'],
    ['no encryption', 'http://registry.npmjs.org/a/-/a-2.0.0.tgz', 'another host'],
    ['a file', 'file:../../etc/passwd', 'a local file'],
    ['a git repository', 'git+ssh://git@github.com/a/a.git#main', 'a git repository'],
    ['another package', address('b', '2.0.0'), 'another package or version'],
    ['another version', address('a', '1.9.9'), 'another package or version'],
    ['a path that climbs', `${REGISTRY_ORIGIN}/a/../b/-/a-2.0.0.tgz`, 'another package or version'],
  ])('does not follow %s', (_, resolved, reason) => {
    const lines = move({ version: '2.0.0', resolved });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`a 1.0.0>2.0.0 It`);
    expect(lines[0]).toContain(reason);
  });

  it('notices a package that moves to another host at the same version', () => {
    const before = { version: '1.0.0', resolved: address('a', '1.0.0') };
    const after = { version: '1.0.0', resolved: 'https://evil.test/a-1.0.0.tgz' };
    expect(move(after, before)).toEqual([
      'a 1.0.0>1.0.0 It comes from another host than the npm registry.',
    ]);
  });

  it('notices other content at the same version', () => {
    const at = (integrity: string): object => ({ version: '1.0.0', integrity });
    expect(move(at(HASH('B')), at(HASH('A')))).toEqual([
      'a 1.0.0>1.0.0 The version is the same, but the lockfile expects other content.',
    ]);
    expect(move(at(`${HASH('B')} ${HASH('A')}`), at(HASH('A')))).toEqual([]);
    expect(move(at(HASH('A')), at('sha1-x='))).toEqual([]);
  });

  it('reads the same rules from pnpm', () => {
    const other = (more: string): readonly string[] =>
      skippedLines(diffLockfile('pnpm-lock.yaml', pnpm('1.0.0'), pnpm('2.0.0', more)));
    expect(other('')).toEqual([]);
    expect(other(", tarball: 'https://evil.test/a.tgz'")[0]).toContain('another host');
    expect(other(", repo: 'https://github.com/a/a', type: git")[0]).toContain('git repository');
  });
});

describe('names and versions in a lockfile', () => {
  it.each([
    ['no version', {}],
    ['a version that is a path', { version: '../../x' }],
    ['a version that is a range', { version: '^1.0.0' }],
    ['a version that is no text', { version: { toString: 1 } }],
    ['a version with text on a second line', { version: '2.0.0\n::set-output' }],
    ['a version with a line break', { version: '2.0.0\n' }],
    ['a version with a letter in front', { version: 'v2.0.0' }],
  ])('skips %s', (_, after) => {
    expect(move(after)).toHaveLength(1);
    expect(move(after)[0]).toContain('Its version is not a valid version.');
  });

  it('skips a name that is not one and cuts it off', () => {
    const name = `../${'x'.repeat(900)}`;
    const lock = (version: string) => ({ [`node_modules/${name}`]: { version } });
    const { bumps, skipped } = diffNpm(lock('1.0.0'), lock('2.0.0'));
    expect(bumps).toEqual([]);
    expect(skipped).toMatchObject([{ why: 'Its name is not a valid package name.' }]);
    expect(skipped[0]?.name).toHaveLength(214);
  });

  it('treats names of object members as names', () => {
    const lock = (version: string): string =>
      `{"lockfileVersion":3,"packages":{"":{},"node_modules/__proto__":{"version":"${version}"},
        "node_modules/constructor":{"version":"${version}","dependencies":{"__proto__":"1"}}}}`;
    const diff = diffLockfile('package-lock.json', lock('1.0.0'), lock('2.0.0'));
    expect(bumpLines(diff)).toEqual(['constructor 1.0.0>2.0.0']);
    expect(skippedLines(diff)).toEqual([
      '__proto__ 1.0.0>2.0.0 Its name is not a valid package name.',
    ]);
    expect(Object.hasOwn(Object.prototype, 'version')).toBe(false);
  });
});

describe('text that is no lockfile', () => {
  const good = npmLock({});
  it.each([
    ['nothing', ''],
    ['text', 'hello'],
    ['null', 'null'],
    ['a list', '[]'],
    ['a number', '3'],
    ['no packages', '{"lockfileVersion":3}'],
    ['packages as a list', '{"lockfileVersion":3,"packages":[]}'],
    ['a package that is a text', '{"lockfileVersion":3,"packages":{"node_modules/a":"1"}}'],
    ['a very long path', npmLock({ [`node_modules/${'a/'.repeat(600)}`]: {} })],
    ['deep brackets', `{"lockfileVersion":3,"packages":${'['.repeat(1_000_000)}`],
  ])('gives one skipped entry for %s', (_, text) => {
    for (const [before, after] of [
      [text, good],
      [good, text],
    ]) {
      const { bumps, skipped } = diffLockfile('package-lock.json', before ?? '', after ?? '');
      expect(bumps).toEqual([]);
      expect(skipped).toMatchObject([{ name: 'package-lock.json', from: null, to: null }]);
    }
  });

  it.each([
    ['an alias', 'a: &x 1\nb: *x\n'],
    ['a duplicate key', 'packages: {}\npackages: {}\n'],
    ['a merge', 'packages:\n  <<: {a: 1}\n'],
    ['a tag', 'packages: !!js/function "x"\n'],
  ])('gives one skipped entry for a pnpm lockfile with %s', (_, more) => {
    const lock = lockOf('jwt-before', 'pnpm-lock.yaml');
    const { bumps, skipped } = diffLockfile(
      'pnpm-lock.yaml',
      lock,
      `lockfileVersion: '9.0'\n${more}`,
    );
    expect(bumps).toEqual([]);
    expect(skipped).toMatchObject([{ why: 'This lockfile cannot be read.' }]);
  });

  it('refuses a lockfile over the size limit without reading it', () => {
    const large = ' '.repeat(LIMITS.lockfileBytes + 1);
    expect(diffLockfile('package-lock.json', good, large).skipped).toMatchObject([
      { why: 'This lockfile is over the size limit.' },
    ]);
  });
});

describe('lockfiles that ask for too much work', () => {
  /** The answer says that the work was counted. A run without an end stops at this limit. */
  const ENOUGH = 120_000;
  const answer = (before: string, after: string): readonly string[] =>
    skippedLines(diffLockfile('package-lock.json', before, after));
  const tooComplex = ['package-lock.json null>null This lockfile is too complex to compare.'];

  it('stops when everything depends on everything', { timeout: ENOUGH }, () => {
    const names = Array.from({ length: 700 }, (_, index) => `p${index}`);
    const dependencies = Object.fromEntries(names.map((name) => [name, '*']));
    const lock = (version: string): string =>
      npmLock(
        Object.fromEntries(
          names.map((name) => [`node_modules/${name}`, { version, dependencies }]),
        ),
      );
    expect(answer(lock('1.0.0'), lock('2.0.0'))).toEqual(tooComplex);
  });

  it('stops when many names are searched from a deep folder', { timeout: ENOUGH }, () => {
    const names = Array.from({ length: 20_000 }, (_, index) => [`missing${index}`, '*']);
    const deep = 'a/'.repeat(500);
    const lock = (version: string): string =>
      npmLock({
        [deep.slice(0, -1)]: {},
        [`${deep}node_modules/z`]: { version, dependencies: Object.fromEntries(names) },
      });
    expect(answer(lock('1.0.0'), lock('2.0.0'))).toEqual(tooComplex);
  });
});
