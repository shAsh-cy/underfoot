import { execFileSync } from 'node:child_process';
import { chmodSync, symlinkSync, truncateSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Repository } from '../../src/node/contract.ts';
import { FileIndex, readText } from '../../src/node/files.ts';
import { readRepository } from '../../src/node/repository.ts';
import { LIMITS } from '../../src/product.ts';
import { temporaryFolder, writeFiles } from './folder.ts';

function repository(files: Readonly<Record<string, string>>): string {
  const root = temporaryFolder();
  writeFiles(root, files);
  return root;
}

const read = (files: Readonly<Record<string, string>>): Promise<Repository> =>
  readRepository(repository(files));

const aliasesOf = ({ aliases }: Repository): Readonly<Record<string, readonly string[]>> =>
  Object.fromEntries(aliases.map(({ pattern, targets }) => [pattern, targets]));

const pathsOf = ({ files }: Repository): readonly string[] => files.map((file) => file.path);

describe('files', () => {
  it('reads every kind of script in a fixed order, and no declarations', async () => {
    const kinds = ['js', 'cjs', 'mjs', 'jsx', 'ts', 'cts', 'mts', 'tsx'];
    const names = kinds.map((kind) => `src/a.${kind}`);
    const others = [
      'src/a.d.ts',
      'src/a.d.mts',
      'src/a.css.d.ts',
      'src/a.d.css.ts',
      'a.json',
      'js',
    ];
    const all = Object.fromEntries([...names, ...others].map((name) => [name, `// ${name}`]));
    const result = await read(all);
    expect(pathsOf(result)).toEqual([...names].sort());
    expect(result.files[0]?.text).toBe('// src/a.cjs');
    expect(result.refused).toEqual([]);
  });

  it('skips installed packages, history and build output', async () => {
    const kept = ['index.js', 'packages/a/src/build/x.js', 'src/dist/a.js', 'distribution/a.js'];
    const skipped = [
      ...['node_modules/a/index.js', 'packages/a/node_modules/b/index.js', '.git/hooks/a.js'],
      ...['dist/a.js', 'packages/a/dist/a.js', '.next/server/a.js', 'coverage/a.js', '.yarn/a.cjs'],
    ];
    const files = Object.fromEntries([...kept, ...skipped].map((name) => [name, '1']));
    const result = await read({ ...files, 'packages/a/package.json': '{}' });
    expect(pathsOf(result)).toEqual([...kept].sort());
  });

  it('follows no link, neither to a file nor to a folder', async () => {
    const outside = repository({ 'secret.js': 'secret', 'tsconfig.json': '{}' });
    const root = repository({ 'a.js': '1' });
    symlinkSync(path.join(outside, 'secret.js'), path.join(root, 'link.js'));
    symlinkSync(outside, path.join(root, 'folder'));
    symlinkSync(root, path.join(root, 'circle'));
    expect(pathsOf(await readRepository(root))).toEqual(['a.js']);
  });

  it('does not read a file that became a link after it was listed', async () => {
    const root = repository({ 'a.js': '1' });
    symlinkSync(path.join(root, 'a.js'), path.join(root, 'b.js'));
    expect(await readText(path.join(root, 'a.js'), 10)).toBe('1');
    expect(await readText(path.join(root, 'b.js'), 10)).toBeNull();
  });

  it('opens a root that is itself a link', async () => {
    const root = repository({ 'a.js': '1' });
    const link = path.join(temporaryFolder(), 'link');
    symlinkSync(root, link);
    expect(pathsOf(await readRepository(link))).toEqual(['a.js']);
  });

  it('does not wait for a named pipe', async () => {
    const root = repository({ 'a.js': '1' });
    execFileSync('mkfifo', [path.join(root, 'pipe.js')]);
    expect(pathsOf(await readRepository(root))).toEqual(['a.js']);
  });

  it('names files over the size limit and folders that are closed', async () => {
    const root = repository({ 'a.js': '1', 'closed/b.js': '2' });
    writeFiles(root, { 'large.js': ' '.repeat(LIMITS.parsedFileBytes + 1) });
    chmodSync(path.join(root, 'closed'), 0o000);
    const result = await readRepository(root);
    chmodSync(path.join(root, 'closed'), 0o755);
    expect(pathsOf(result)).toEqual(['a.js']);
    expect(result.refused).toEqual(['large.js', 'closed']);
  });

  it('stops at the total size', { timeout: 30_000 }, async () => {
    const most = LIMITS.unpackedBytes / LIMITS.parsedFileBytes;
    const names = Array.from({ length: most + 2 }, (_, index) => `f${100 + index}.js`);
    const root = repository(Object.fromEntries(names.map((name) => [name, ''])));
    // Files with a size but no content on the disk, so that the test does not write 210 MB.
    for (const name of names) truncateSync(path.join(root, name), LIMITS.parsedFileBytes);
    const result = await readRepository(root);
    expect(result.files).toHaveLength(most);
    expect(result.refused).toEqual(names.slice(most));
  });

  it('fails when the root is not there', async () => {
    await expect(readRepository(path.join(temporaryFolder(), 'nothing'))).rejects.toThrow('ENOENT');
  });
});

describe('settings of TypeScript', () => {
  it('reads paths with comments and trailing commas', async () => {
    const result = await read({
      'tsconfig.json': `\uFEFF{
        // "paths": { "no/*": ["src/*"] },
        "compilerOptions": { /* "baseUrl": "x", */
          "paths": { "@/*": ["./src/*", "./gone/*",], "util": ["src/util"], "url//*": ["./src/*"] },
        },
      }`,
      'src/util.ts': '1',
    });
    expect(aliasesOf(result)).toEqual({
      '@/*': ['src/*'],
      util: ['src/util'],
      'url//*': ['src/*'],
    });
  });

  it('resolves paths from the file that has them, through extends', async () => {
    const result = await read({
      'config/base.json': '{"compilerOptions":{"paths":{"#/*":["../lib/*"],"x":["../lib/a"]}}}',
      'config/other.json': `{"compilerOptions":{"paths":{"~/*":["\${configDir}/src/*"]}}}`,
      'app/tsconfig.json': '{"extends":["../config/base","../config/other.json"]}',
      'web/jsconfig.json': '{"extends":"../config/base.json"}',
      'lib/a.ts': '1',
      'app/src/a.ts': '1',
    });
    expect(aliasesOf(result)).toEqual({ '~/*': ['app/src/*'], '#/*': ['lib/*'], x: ['lib/a'] });
  });

  it('offers what is in baseUrl, but not under the name of a dependency', async () => {
    const result = await read({
      'package.json': '{"dependencies":{"lodash":"4","@scope/a":"1"}}',
      'tsconfig.json': '{"compilerOptions":{"baseUrl":"./src"}}',
      'src/components/a.tsx': '1',
      'src/helper.ts': '1',
      'src/lodash/index.ts': '1',
      'src/@scope/x.ts': '1',
    });
    expect(aliasesOf(result)).toEqual({
      'components/*': ['src/components/*'],
      helper: ['src/helper.ts'],
    });
  });

  it('reads the files that a solution is split into', async () => {
    const result = await read({
      'tsconfig.json': '{"files":[],"references":[{"path":"./tsconfig.app.json"},{"path":3}]}',
      'tsconfig.app.json': '{"compilerOptions":{"paths":{"@/*":["./src/*"]}},"references":[]}',
      'src/a.ts': '1',
    });
    expect(aliasesOf(result)).toEqual({ '@/*': ['src/*'] });
  });

  it('extends nothing outside of the repository', async () => {
    const text = `{"compilerOptions":{"paths":{"out":["\${configDir}/a"]}}}`;
    const outside = repository({ 'base.json': text });
    const root = repository({ 'a.ts': '1', 'base.json': text });
    symlinkSync(outside, path.join(root, 'link'));
    symlinkSync(path.join(outside, 'base.json'), path.join(root, 'linked.json'));
    const aliasesWith = async (name: string): Promise<unknown> => {
      writeFiles(root, { 'tsconfig.json': JSON.stringify({ extends: name }) });
      return aliasesOf(await readRepository(root));
    };
    expect(await aliasesWith('./base')).toEqual({ out: ['a'] });
    const names = [
      ...[`../${path.basename(outside)}/base.json`, `${outside}/base.json`, './link/base.json'],
      ...['./linked.json', 'base.json', 'base', '@scope/base', `./../${path.basename(root)}/base`],
    ];
    for (const name of names) expect([name, await aliasesWith(name)]).toEqual([name, {}]);
  });

  it('gives no target outside of the repository', async () => {
    const paths = { up: ['../../etc/passwd'], abs: ['/etc/x'], all: ['../*'], 'x/*': ['../*'] };
    const options = { baseUrl: '../..', paths };
    const config = JSON.stringify({ compilerOptions: options });
    expect(aliasesOf(await read({ 'tsconfig.json': config, 'a.ts': '1' }))).toEqual({});
  });

  it.each([
    ['settings that extend each other', '{"extends":"./b.json"}', '{"extends":"./tsconfig.json"}'],
    ['settings that extend themselves', '{"extends":"./tsconfig"}', ''],
    ['text that is not JSON', '{"compilerOptions": }', ''],
    [
      'wrong types',
      '{"extends":{},"references":{},"compilerOptions":{"paths":[1],"baseUrl":2}}',
      '',
    ],
    ['an open comment', '{"compilerOptions":{"baseUrl":"." /* ', ''],
    ['an open string', '{"compilerOptions":{"baseUrl":".', ''],
  ])('ignores %s', async (_, config, other) => {
    const result = await read({ 'tsconfig.json': config, 'b.json': other, 'a.ts': '1' });
    expect(pathsOf(result)).toEqual(['a.ts']);
    expect(result.aliases).toEqual([]);
  });

  it('looks into a folder once, however often it is named', async () => {
    const targets = Array.from({ length: 1000 }, (_, index) => `${'./'.repeat(1 + index)}*`);
    const files = Object.fromEntries(
      Array.from({ length: 500 }, (_, index) => [`src${index}/a.js`, '1']),
    );
    const config = JSON.stringify({ compilerOptions: { paths: { '*': targets } } });
    const entries = vi.spyOn(FileIndex.prototype, 'entries');
    expect((await read({ ...files, 'tsconfig.json': config })).aliases).toHaveLength(500);
    expect(entries).toHaveBeenCalledTimes(1);
    entries.mockRestore();
  });

  it('drops targets in installed packages and patterns that are none', async () => {
    const paths = {
      react: ['./node_modules/@types/react'],
      'a*b*': ['./src/*'],
      '*': ['./types/*'],
      '': ['./src/a'],
      'one/*': ['./src/a'],
      lone: ['./src/*'],
      __proto__x: ['./src/a.ts'],
    };
    const result = await read({
      'tsconfig.json': JSON.stringify({ compilerOptions: { paths } }),
      'src/a.ts': '1',
      'types/thing.ts': '1',
    });
    expect(aliasesOf(result)).toEqual({ __proto__x: ['src/a.ts'], thing: ['types/thing.ts'] });
  });
});

describe('workspaces', () => {
  const packages = {
    'packages/ui/package.json':
      '{"name":"@app/ui","exports":{".":"./dist/main.js","./x":"./x.js"}}',
    'packages/ui/src/main.ts': '1',
    'packages/ui/x.js': '1',
    'packages/old/package.json': '{"name":"old","main":"lib/start"}',
    'packages/old/lib/start.js': '1',
    'tools/cli/package.json': '{"name":"cli"}',
    'tools/cli/index.mjs': '1',
  };

  it('reads the list of npm in both forms', async () => {
    const expected = {
      '@app/ui': ['packages/ui/src/main.ts'],
      '@app/ui/x': ['packages/ui/x.js'],
      '@app/ui/*': ['packages/ui/*'],
      old: ['packages/old/lib/start.js'],
      'old/*': ['packages/old/*'],
    };
    for (const workspaces of [['packages/*'], { packages: ['./packages/*/'] }]) {
      const root = JSON.stringify({ name: 'root', workspaces });
      expect(aliasesOf(await read({ ...packages, 'package.json': root }))).toEqual(expected);
    }
  });

  it('reads the list of pnpm, with folders that are left out', async () => {
    const list = "packages:\n  - '**'\n  - '!packages/old'\n";
    const result = await read({ ...packages, 'pnpm-workspace.yaml': list });
    expect(Object.keys(aliasesOf(result))).toEqual([
      '@app/ui',
      '@app/ui/x',
      '@app/ui/*',
      'cli',
      'cli/*',
    ]);
    expect(result.refused).toEqual([]);
  });

  it('names a list of pnpm that it cannot read', async () => {
    const list = 'packages: &all\n  - "*"\n';
    const result = await read({ ...packages, 'pnpm-workspace.yaml': list });
    expect(result.refused).toEqual(['pnpm-workspace.yaml']);
    expect(result.aliases).toEqual([]);
  });

  it('names a list whose patterns need too much work', async () => {
    const deep = `${'a/'.repeat(200)}package.json`;
    const workspaces = new Array(2000).fill(`${'**/a/'.repeat(60)}b`);
    const files = { 'package.json': JSON.stringify({ workspaces }), [deep]: '{"name":"x"}' };
    expect((await read(files)).refused).toEqual(['package.json']);
  });

  it('offers nothing outside of the package folder', async () => {
    const manifest = '{"name":"a","main":"../../../x.js","exports":{"./up":"./../../b/i.js"}}';
    const result = await read({
      'package.json': '{"workspaces":["p/*"]}',
      'p/a/package.json': manifest,
      'p/a/index.js': '1',
      'x.js': '1',
    });
    expect(aliasesOf(result)).toEqual({ a: ['p/a/index.js'], 'a/*': ['p/a/*'] });
  });
});
