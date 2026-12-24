import { symlinkSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { AcquireError } from '../../src/acquire/error.ts';
import { TOO_MANY } from '../../src/cli-report.ts';
import { runCli } from '../../src/cli-run.ts';
import type { Report } from '../../src/core/result.ts';
import { isPackageResult } from '../../src/core/validate.ts';
import { readRepository } from '../../src/node/repository.ts';
import { LIMITS } from '../../src/product.ts';
import type { Services } from '../../src/services.ts';
import { sample } from '../render/samples.ts';
import { type Files, lockfile, TestRepository } from './repository.ts';
import { type TestServices, testServices } from './services.ts';

interface Outcome {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly services: TestServices;
}

async function run(args: readonly string[], changes: Partial<Services> = {}): Promise<Outcome> {
  const services = testServices(changes);
  const code = await runCli(args, services);
  return { code, out: services.out.join(''), err: services.errors.join(''), services };
}

const repositories: TestRepository[] = [];
afterEach(() => {
  for (const one of repositories.splice(0)) one.remove();
});

/** A repository with a branch that changed something since `main`. */
function branched(base: Files, change: Files): TestRepository {
  const repository = new TestRepository();
  repositories.push(repository);
  repository.commit('Base', base);
  repository.git('checkout', '--quiet', '-b', 'topic');
  repository.commit('Change', change);
  return repository;
}

const GLOB = `import pm from 'picomatch';\npm('*');\n`;
const PICOMATCH = ['picomatch', '4.0.6', '4.0.7'];

describe('usage', () => {
  it('shows help and the version', async () => {
    const { code, out } = await run(['--help']);
    expect([code, out.includes('--since <branch>')]).toEqual([0, true]);
    expect((await run(['--version'])).out).toMatch(/^\d+\.\d+\.\d+\n$/);
  });

  it.each([
    [[], 'Which package?'],
    [['a'], 'Give a package name and two versions'],
    [['a', '1', '2', '3'], 'Give a package name and two versions'],
    [['--nope'], 'There is no option --nope.'],
    [['--in'], 'The option --in has a wrong value.'],
    [['a', '1', '2', '--fail-on', 'always'], '--fail-on takes broken_import, reaches, never.'],
    [['a', '1', '2', '--dep', 'jws@3'], '--dep takes name@from..to'],
    [['--since', 'main', 'a'], '--since checks the lockfile'],
    [['--since', 'main', '--dep', 'a@1..2'], '--since checks the lockfile'],
  ])('refuses %j with one sentence', async (args, sentence) => {
    const { code, out, err } = await run(args);
    expect([code, out]).toEqual([2, '']);
    expect(err).toContain(sentence);
    expect(err.match(/\n/g)).toHaveLength(1);
  });
});

describe('comparing two versions', () => {
  it('starts from the exports when there is no folder', async () => {
    const { code, out, services } = await run([...PICOMATCH, '--dep', '@a/b@1.0.0..2.0.0']);
    expect(code).toBe(0);
    expect(out).toContain('picomatch 4.0.6 to 4.0.7');
    expect(services.analyzed[0]?.consumer).toEqual({ kind: 'exports', mode: 'require' });
    expect(services.loaded[0]?.pins).toEqual([
      { name: '@a/b', from: '1.0.0', to: '2.0.0', fromIntegrity: null, toIntegrity: null },
    ]);
  });

  it('walks to the code in a folder', async () => {
    const { root } = branched({ 'src/glob.ts': GLOB }, {});
    const { code, out, services } = await run([...PICOMATCH, '--in', root]);
    expect([code, out.includes('src/glob.ts:12')]).toEqual([0, true]);
    expect(services.analyzed[0]?.consumer).toMatchObject({
      kind: 'files',
      files: [{ path: 'src/glob.ts' }],
    });
  });

  it('takes the versions of dependencies from the lockfile in the folder', async () => {
    const packages = {
      '': {},
      'node_modules/picomatch': { version: '4.0.6', dependencies: { low: '^1.0.0' } },
      'node_modules/low': { version: '1.0.0', integrity: 'sha512-AAAA' },
    };
    const lock = JSON.stringify({ lockfileVersion: 3, packages });
    const { root } = branched({ 'src/glob.ts': GLOB, 'package-lock.json': lock }, {});
    const { err, services } = await run([...PICOMATCH, '--in', root]);
    expect(err).toBe('');
    expect(services.loaded[0]).toMatchObject({ pins: null });
    expect([...(services.loaded[0]?.locked ?? [])]).toEqual([
      ['low', { version: '1.0.0', integrity: 'sha512-AAAA' }],
    ]);
    const named = await run([...PICOMATCH, '--in', root, '--dep', 'low@1.1.0..1.2.0']);
    expect(named.services.loaded[0]?.locked).toBeUndefined();
  });

  it('goes on with the newest versions when the lockfile in the folder cannot be read', async () => {
    const repository = branched({ 'src/glob.ts': GLOB, 'yarn.lock': 'a' }, {});
    symlinkSync('/etc/hostname', `${repository.root}/package-lock.json`);
    const { code, err, services } = await run([...PICOMATCH, '--in', repository.root]);
    expect([code, services.loaded[0]?.locked]).toEqual([0, undefined]);
    expect(err).toBe(
      'package-lock.json is a link or a folder, so it was not read. The newest versions that fit are compared.\n' +
        'yarn.lock: This lockfile format is not supported. npm versions 2 and 3 and pnpm version 9 are. The newest versions that fit are compared.\n',
    );
  });

  it('says when the folder does not use the package', async () => {
    const { root } = branched({ 'src/glob.ts': 'export {};' }, {});
    const { code, err } = await run([...PICOMATCH, '--in', root]);
    expect([code, err]).toEqual([3, `picomatch is not imported by your code in ${root}.\n`]);
    const broken = branched({ 'a.ts': `import pm from 'picomatch'; const = ;` }, {});
    expect((await run([...PICOMATCH, '--in', broken.root])).err).toContain(
      'picomatch is named in a file of yours that could not be parsed',
    );
  });

  it('counts a file of the user that could not be parsed as a gap', async () => {
    const { root } = branched(
      { 'a.ts': GLOB, 'b.ts': `import pm from 'picomatch'; const = ;` },
      {},
    );
    const { out } = await run([...PICOMATCH, '--in', root]);
    expect(out).toContain('This check is incomplete: 1 file could not be parsed.');
  });

  it('prints JSON with nothing hidden in it', async () => {
    const detail = 'a\u202eb\u009b\u{e0001}';
    const analyze: Services['analyze'] = (input) => ({
      ...testServices().analyze(input),
      detail,
    });
    const { out } = await run([...PICOMATCH, '--json'], { analyze });
    expect(out).toContain('a\\u202eb\\u009b\\udb40\\udc01');
    const report = JSON.parse(out) as { readonly results: readonly unknown[] };
    expect(report.results.every(isPackageResult)).toBe(true);
    expect(report.results[0]).toMatchObject({ detail });
  });

  it.each([
    ['reaches', 'picomatch', 1],
    ['broken_import', 'picomatch', 0],
    ['never', 'picomatch', 0],
    ['broken_import', 'lru-cache', 1],
    ['reaches', 'lru-cache', 1],
    ['reaches', 'immer', 0],
  ])('with --fail-on %s and %s ends with %i', async (failOn, name, code) => {
    expect((await run([name, '1.0.0', '1.0.1', '--fail-on', failOn])).code).toBe(code);
  });

  it('ends with code 3 when the one package of the command cannot be downloaded', async () => {
    const { root } = branched({ 'a.ts': `import 'offline';` }, {});
    expect(await run(['offline', '1.0.0', '1.0.1', '--in', root])).toMatchObject({
      code: 3,
      out: '',
      err: 'We could not read this package. The download failed (the npm registry did not answer), so this upgrade was not checked.\n',
    });
  });

  it('explains a failure in one sentence', async () => {
    const failing = (error: unknown): Partial<Services> => ({
      loadPair: async () => {
        throw error;
      },
    });
    const unknown = new AcquireError('unknown_version', 'a@9\u001b[31m');
    expect(await run(PICOMATCH, failing(unknown))).toMatchObject({
      code: 3,
      err: 'The check could not finish, because one of the versions is not on the npm registry: a@9\\u{1b}[31m.\n',
    });
    expect((await run(PICOMATCH, failing(new Error('odd')))).err).toContain('because odd.');
    expect((await run(PICOMATCH, failing('text'))).err).toContain('because unknown reason.');
  });
});

describe('--since', () => {
  it('compares what changed in lockfiles, also before it is committed', async () => {
    const repository = branched(
      {
        'src/glob.ts': `${GLOB}import ms from 'ms';\nms(1);`,
        'package-lock.json': lockfile({ picomatch: '4.0.6', ms: '2.1.2', eslint: '1.0.0' }),
        'web/pnpm-lock.yaml': lockfile({ picomatch: '4.0.6' }),
      },
      { 'web/pnpm-lock.yaml': lockfile({ picomatch: '4.0.7' }) },
    );
    const versions = { picomatch: '4.0.7', ms: '2.1.3', eslint: '1.0.1' };
    repository.write({ 'package-lock.json': lockfile(versions) });
    const { code, out, services } = await run(['--since', 'main', '--in', repository.root]);
    expect(code).toBe(0);
    expect(services.loaded.map((one) => one.name).toSorted()).toEqual(['ms', 'picomatch']);
    expect(out).toContain('2 of your 4 call sites reach code that changed.');
    expect(out).toContain('ms 2.1.2 to 2.1.3: The code you load is the same in both versions.');
    expect(out).toContain('1 package not compared\n  eslint: not imported by your code');
  });

  it('names files of the user that nobody read', async () => {
    const repository = branched(
      { 'src/glob.ts': GLOB, 'package-lock.json': lockfile({ picomatch: '4.0.6' }) },
      { 'package-lock.json': lockfile({ picomatch: '4.0.7' }) },
    );
    repository.write({ 'src/large.js': ' '.repeat(LIMITS.parsedFileBytes + 1) });
    const command = ['--since', 'main', '--in', repository.root];
    const real = { readRepository };
    expect((await run(command, real)).out).toContain(
      '1 file of yours not read, too large or closed\n  src/large.js',
    );
    const report: unknown = JSON.parse((await run([...command, '--json'], real)).out);
    expect(report).toMatchObject({ unread: ['src/large.js'] });
  });

  it('is done at once when no lockfile changed', async () => {
    const { root } = branched({ 'package-lock.json': '{}' }, { 'a.ts': GLOB });
    expect(await run(['--since', 'main', '--in', root])).toMatchObject({
      code: 0,
      out: 'No package that your code uses changed.\n',
    });
  });

  it('says what it could not do', async () => {
    const { root } = branched({ 'package-lock.json': '{}' }, {});
    const { code, err } = await run(['--since', 'nothing', '--in', root]);
    expect([code, err]).toEqual([3, 'git found no common commit with nothing in this folder.\n']);
  });

  it('goes on after a package that fails and ends with code 3 when a second run can help', async () => {
    const names = ['picomatch', 'offline', 'large', 'unknown'];
    const code = names.map((name) => `import '${name}';`).join('\n');
    const versions = (version: string): string =>
      lockfile(Object.fromEntries(names.map((name) => [name, version])));
    const { root } = branched(
      { 'a.ts': code, 'package-lock.json': versions('1.0.0') },
      { 'package-lock.json': versions('1.0.1') },
    );
    const found = await run(['--since', 'main', '--in', root]);
    expect(found.code).toBe(3);
    expect(found.err).toBe(
      'unknown: no result for unknown\nSome packages could not be checked. The report says why.\n',
    );
    expect(found.out).toContain('The download failed (the npm registry did not answer)');
    expect(found.out).toContain('It is over a size limit (the archive is too large)');
    expect(found.out).toContain('The reason is not known');
    expect((await run(['--since', 'main', '--in', root, '--fail-on', 'reaches'])).code).toBe(1);
  });

  it('compares a limited number of packages, names the others and does not call that done', async () => {
    const names = Array.from({ length: LIMITS.comparedPackages + 2 }, (_, index) => `p${index}`);
    const versions = (version: string): string =>
      lockfile(Object.fromEntries(names.map((name) => [name, version])));
    const { root } = branched(
      {
        'a.ts': names.map((name) => `import '${name}';`).join('\n'),
        'package-lock.json': versions('1.0.0'),
      },
      { 'package-lock.json': versions('1.0.1') },
    );
    const analyze = () => sample('unchanged');
    const found = await run(['--since', 'main', '--in', root, '--json'], { analyze });
    const { results, skipped }: Report = JSON.parse(found.out);
    expect([found.code, results.length]).toEqual([3, LIMITS.comparedPackages]);
    expect(skipped.map(({ name, why }) => [name, why])).toEqual(
      names.slice(-2).map((name) => [name, TOO_MANY]),
    );
  });

  it('does not list a dependency that is compared with its parent', async () => {
    const pins = [{ name: 'jws', from: '1', to: '2', fromIntegrity: null, toIntegrity: null }];
    const bump = { lockfile: 'x', from: '1', to: '1', fromIntegrity: null, toIntegrity: null };
    const bumps = [
      { ...bump, name: 'picomatch', pins },
      { ...bump, name: 'jws', to: '2', pins: null },
      { ...bump, name: 'other', to: '2', pins: null },
    ];
    const { root } = branched({ 'a.ts': GLOB }, { 'package-lock.json': '{}' });
    const diffLockfile = () => ({ bumps: [...bumps, ...bumps], skipped: [] });
    const { out, services } = await run(['--since', 'main', '--in', root], { diffLockfile });
    expect(services.loaded).toHaveLength(1);
    expect(out).toContain('1 package not compared\n  other: not imported by your code');
  });

  it('does not follow a link out of the repository', async () => {
    const repository = branched({ 'a.ts': GLOB }, {});
    symlinkSync('/etc/hostname', `${repository.root}/package-lock.json`);
    expect((await run(['--since', 'main', '--in', repository.root])).err).toBe(
      'package-lock.json is a link or a folder, so it was not read.\n',
    );
  });
});
