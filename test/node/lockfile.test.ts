import { describe, expect, it } from 'vitest';
import { diffLockfile, readLocked } from '../../src/node/lockfile.ts';
import { bumpLines, diffNpm, diffProjects, lockOf, npmLock, skippedLines, TOOLS } from './locks.ts';

const INNER = 'Only a copy that another package uses changed. Your code imports a different copy.';
const HOST = 'It comes from another host than the npm registry.';

describe.each(TOOLS)('%s from the real tool', (file) => {
  it('finds a package and the dependencies that moved with it', () => {
    const diff = diffProjects(file, 'jwt-before', 'jwt-after');
    expect(diff.skipped).toEqual([]);
    expect(bumpLines(diff)).toEqual([
      'jsonwebtoken 9.0.2>9.0.3 with jws 3.2.2>4.0.1',
      'jwa 1.4.2>2.0.2',
      'jws 3.2.2>4.0.1 with jwa 1.4.2>2.0.2',
    ]);
  });

  it('takes the hashes from the lockfile', () => {
    const [first] = diffProjects(file, 'jwt-before', 'jwt-after').bumps;
    const pin = first?.pins?.find(({ name }) => name === 'jws');
    const hashes = [first?.fromIntegrity, first?.toIntegrity, pin?.fromIntegrity, pin?.toIntegrity];
    expect(new Set(hashes).size).toBe(4);
    for (const hash of hashes) expect(hash).toMatch(/^sha512-[A-Za-z0-9+/]{86}==$/);
    expect(first?.lockfile).toBe(file);
  });

  it('gives the installed dependencies of one package, with their hashes', () => {
    const { versions, why } = readLocked(file, lockOf('jwt-before', file), 'jsonwebtoken');
    expect([why, versions.get('jws')?.version]).toEqual([null, '3.2.2']);
    expect(versions.get('jws')?.integrity).toMatch(/^sha512-/);
    expect(readLocked(file, lockOf('jwt-before', file), 'none').versions.size).toBe(0);
  });

  it('names a package that did not move when its dependency did', () => {
    const diff = diffProjects(file, 'jwt-before', 'transitive-after');
    expect(bumpLines(diff)).toEqual([
      'jsonwebtoken 9.0.2>9.0.2 with jws 3.2.2>3.2.3',
      'jws 3.2.2>3.2.3',
    ]);
    expect(diff.bumps[0]?.pins).toHaveLength(1);
  });

  it('reads workspaces, nested copies, aliases, peers and foreign packages', () => {
    const diff = diffProjects(file, 'mixed-before', 'mixed-after');
    const lines = bumpLines(diff).filter((line) => !line.startsWith('@esbuild/'));
    expect(lines.filter((line) => !line.startsWith('esbuild '))).toEqual([
      'make-dir 3.1.0>4.0.0 with semver 6.3.2>7.8.6',
      'picomatch 4.0.6>4.0.7',
      'react 19.1.0>19.1.1',
      'react-dom 19.1.0>19.1.1',
      'semver 6.3.0>6.3.1',
      'semver 7.8.5>7.8.6',
    ]);
    const git = file === 'pnpm-lock.yaml' ? HOST : 'It comes from a git repository.';
    expect(skippedLines(diff)).toEqual([
      `is-number 4.0.0>6.0.0 ${INNER}`,
      `is-number 6.0.0>7.0.0 ${git}`,
      `is-odd 2.0.0>3.0.1 ${HOST}`,
      'old-semver 5.7.1>5.7.2 It is installed under another name.',
      `semver 6.3.2>7.8.6 ${INNER}`,
    ]);
  });

  it('finds nothing in the same file and the reverse in the other direction', () => {
    expect(diffProjects(file, 'mixed-after', 'mixed-after')).toEqual({ bumps: [], skipped: [] });
    expect(bumpLines(diffProjects(file, 'jwt-after', 'jwt-before'))[0]).toBe(
      'jsonwebtoken 9.0.3>9.0.2 with jws 4.0.1>3.2.2',
    );
  });

  it('is the same every time and for a path in a folder', () => {
    const [before, after] = [lockOf('mixed-before', file), lockOf('mixed-after', file)];
    const first = JSON.stringify(diffLockfile(`apps/web/${file}`, before, after));
    expect(JSON.stringify(diffLockfile(`apps/web/${file}`, before, after))).toBe(first);
    expect(first).toContain(`"lockfile":"apps/web/${file}"`);
  });
});

describe('npm install paths', () => {
  const at = (version: string, more: object = {}): object => ({ version, ...more });

  it('pairs versions by place when a package is there several times', () => {
    const before = {
      'node_modules/a': at('1.0.0'),
      'node_modules/b': at('1.0.0', { dependencies: { a: '^2.0.0' } }),
      'node_modules/b/node_modules/a': at('2.0.0'),
    };
    const after = { ...before, 'node_modules/b/node_modules/a': at('2.1.0') };
    const diff = diffNpm(before, after);
    expect(bumpLines(diff)).toEqual(['b 1.0.0>1.0.0 with a 2.0.0>2.1.0']);
    expect(skippedLines(diff)).toEqual([`a 2.0.0>2.1.0 ${INNER}`]);
  });

  it('follows a dependency that moved to another folder', () => {
    const b = at('1.0.0', { dependencies: { a: '*' } });
    const nested = { 'node_modules/b': b, 'node_modules/b/node_modules/a': at('1.0.0') };
    const diff = diffNpm(nested, { 'node_modules/b': b, 'node_modules/a': at('1.1.0') });
    expect(bumpLines(diff)).toEqual(['a 1.0.0>1.1.0', 'b 1.0.0>1.0.0 with a 1.0.0>1.1.0']);
  });

  it('does not blame a copy that user code only started or stopped to import', () => {
    const lock = (inner: string, more: object = {}): Record<string, unknown> => ({
      ...{ 'node_modules/b': at('1.0.0', { dependencies: { a: '*' } }), ...more },
      'node_modules/b/node_modules/a': at(inner),
    });
    const other = { 'node_modules/a': at('3.0.0') };
    for (const diff of [
      diffNpm(lock('1.0.0'), lock('2.0.0', other)),
      diffNpm(lock('1.0.0', other), lock('2.0.0')),
    ]) {
      expect(bumpLines(diff)).toEqual(['b 1.0.0>1.0.0 with a 1.0.0>2.0.0']);
      expect(skippedLines(diff)).toEqual([`a 1.0.0>2.0.0 ${INNER}`]);
    }
  });

  it('does not take a copy that was merged into another one for a change of that one', () => {
    const b = at('1.0.0', { dependencies: { a: '*' } });
    const before = { 'node_modules/a': at('2.0.0'), 'node_modules/b': b };
    const diff = diffNpm({ ...before, 'node_modules/b/node_modules/a': at('1.0.0') }, before);
    expect(bumpLines(diff)).toEqual(['b 1.0.0>1.0.0 with a 1.0.0>2.0.0']);
    expect(skippedLines(diff)).toEqual([`a 1.0.0>2.0.0 ${INNER}`]);
  });

  it('names the same change in two workspaces once', () => {
    const lock = (version: string): Record<string, unknown> => ({
      'packages/x': {},
      'packages/y': {},
      'packages/x/node_modules/a': at(version),
      'packages/y/node_modules/a': at(version),
    });
    expect(bumpLines(diffNpm(lock('1.0.0'), lock('1.1.0')))).toEqual(['a 1.0.0>1.1.0']);
  });

  it('sees a copy under its own name after it was seen as an alias', () => {
    const lock = (version: string): string =>
      [
        "lockfileVersion: '9.0'",
        'importers:',
        '  .:',
        '    dependencies:',
        `      alias: {specifier: 'npm:low@*', version: low@${version}}`,
        "      top: {specifier: '*', version: 1.0.0}",
        `packages: {low@${version}: {}, top@1.0.0: {}}`,
        'snapshots:',
        `  low@${version}: {}`,
        `  top@1.0.0: {dependencies: {low: ${version}}}`,
      ].join('\n');
    const diff = diffLockfile('pnpm-lock.yaml', lock('1.0.0'), lock('1.1.0'));
    expect(bumpLines(diff)).toEqual(['low 1.0.0>1.1.0', 'top 1.0.0>1.0.0 with low 1.0.0>1.1.0']);
    expect(skippedLines(diff)).toEqual(['alias 1.0.0>1.1.0 It is installed under another name.']);
  });

  it('leaves out optional dependencies, additions and removals', () => {
    const app = at('1.0.0', { optionalDependencies: { bin: '*' } });
    const before = { 'node_modules/app': app, 'node_modules/bin': at('1.0.0') };
    const after = { ...before, 'node_modules/bin': at('1.0.1'), 'node_modules/new': at('1.0.0') };
    expect(bumpLines(diffNpm(before, after))).toEqual(['bin 1.0.0>1.0.1']);
    expect(diffNpm({ ...before, 'node_modules/old': at('1.0.0') }, before)).toEqual({
      bumps: [],
      skipped: [],
    });
  });

  it('ends in dependencies that form a circle', () => {
    const lock = (version: string): Record<string, unknown> => ({
      'node_modules/a': at(version, { dependencies: { b: '*' } }),
      'node_modules/b': at('1.0.0', { dependencies: { a: '*' } }),
    });
    expect(bumpLines(diffNpm(lock('1.0.0'), lock('2.0.0')))).toEqual([
      'a 1.0.0>2.0.0',
      'b 1.0.0>1.0.0 with a 1.0.0>2.0.0',
    ]);
  });
});

describe('files that are not compared', () => {
  const good = npmLock({});
  it.each<[string, string, string | null, string | null, RegExp]>([
    ['yarn', 'yarn.lock', 'a', 'b', /not supported/],
    ['bun', 'bun.lock', 'a', 'b', /not supported/],
    [
      'npm 6',
      'package-lock.json',
      '{"lockfileVersion":1,"dependencies":{}}',
      good,
      /not supported/,
    ],
    ['pnpm 8', 'pnpm-lock.yaml', "lockfileVersion: '6.0'\n", 'a: b', /not supported/],
    ['pnpm 13', 'pnpm-lock.yaml', '---\na: b\n---\n{"lockfileVersion": "13.0"}\n', '', /not supp/],
    ['a new lockfile', 'package-lock.json', null, good, /new or was removed/],
    ['a removed lockfile', 'pnpm-lock.yaml', '', null, /new or was removed/],
  ])('says so for %s', (_, file, before, after, why) => {
    const { bumps, skipped } = diffLockfile(`app/${file}`, before, after);
    expect(bumps).toEqual([]);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatchObject({ name: `app/${file}`, from: null, to: null });
    expect(skipped[0]?.why).toMatch(why);
  });
});
