import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createGit, GitError } from '../../src/node/git.ts';
import { temporaryFolder, writeFiles } from './folder.ts';

/** Runs git for the test itself, with an identity that no file of the machine provides. */
function git(root: string, ...args: readonly string[]): string {
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
  return execFileSync('git', ['-C', root, ...identity, ...args], { env, encoding: 'utf8' }).trim();
}

function commit(root: string, files: Readonly<Record<string, string>>): string {
  writeFiles(root, files);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--no-verify', '-m', 'x');
  return git(root, 'rev-parse', 'HEAD');
}

/** Two commits: lockfiles at several places change in the second one. */
function history(): { root: string; first: string; second: string } {
  const root = temporaryFolder();
  git(root, 'init', '-q', '-b', 'main');
  const first = commit(root, {
    'package-lock.json': '1',
    'apps/web/pnpm-lock.yaml': '1',
    'apps/same/package-lock.json': '1',
    'readme.md': '1',
    "odd 'na\u00efme'/package-lock.json": 'odd',
  });
  const second = commit(root, {
    'package-lock.json': '2',
    'apps/web/pnpm-lock.yaml': '2',
    'apps/new/yarn.lock': '1',
    'readme.md': '2',
    'fixtures/node_modules/a/package-lock.json': '2',
    "odd 'na\u00efme'/package-lock.json": 'odder',
  });
  return { root, first, second };
}

describe('changedLockfiles', () => {
  it('lists lockfiles that differ and nothing else', async () => {
    const { root, first, second } = history();
    const changed = [
      'apps/new/yarn.lock',
      'apps/web/pnpm-lock.yaml',
      "odd 'na\u00efme'/package-lock.json",
      'package-lock.json',
    ];
    expect(await createGit(root).changedLockfiles(first, second)).toEqual(changed);
    expect(await createGit(root).changedLockfiles('HEAD^1', 'HEAD')).toEqual(changed);
    expect(await createGit(root).changedLockfiles(second, second)).toEqual([]);
  });

  it('gives paths relative to the folder it was opened with', async () => {
    const { root } = history();
    const git = createGit(path.join(root, 'apps', 'web'));
    expect(await git.changedLockfiles('HEAD^', 'HEAD')).toEqual(['pnpm-lock.yaml']);
    expect(await git.show('HEAD^', 'pnpm-lock.yaml')).toBe('1');
  });
});

describe('show', () => {
  it('reads a file as it was, byte for byte', async () => {
    const { root, first, second } = history();
    const git = createGit(root);
    expect(await git.show(first, 'package-lock.json')).toBe('1');
    expect(await git.show(second.slice(0, 7), 'package-lock.json')).toBe('2');
    expect(await git.show('HEAD', "odd 'na\u00efme'/package-lock.json")).toBe('odder');
  });

  it.each(['missing.json', 'apps', 'apps/', '*.json', ':/package-lock.json', ':(glob)**/*.json'])(
    'gives null for %j, which is no file in the commit',
    async (name) => {
      const { root } = history();
      expect(await createGit(root).show('HEAD', name)).toBeNull();
    },
  );

  it('gives null for a link instead of what it points at', async () => {
    const { root } = history();
    const target = git(root, 'hash-object', '-w', 'readme.md');
    git(root, 'update-index', '--add', '--cacheinfo', `120000,${target},link/package-lock.json`);
    git(root, 'commit', '-q', '-m', 'x');
    expect(await createGit(root).show('HEAD', 'link/package-lock.json')).toBeNull();
  });
});

describe('mergeBase', () => {
  it('finds the common commit', async () => {
    const { root, first } = history();
    git(root, 'checkout', '-q', '-b', 'feature/one', first);
    commit(root, { 'a.js': '1' });
    expect(await createGit(root).mergeBase('main')).toBe(first);
  });

  it('fails when there is no common commit', async () => {
    const { root } = history();
    git(root, 'checkout', '-q', '--orphan', 'other');
    commit(root, { 'a.js': '1' });
    await expect(createGit(root).mergeBase('main')).rejects.toThrow(GitError);
  });
});

describe('arguments', () => {
  it.each([
    ...[
      '',
      '--output=x',
      '-p',
      'main',
      'HEAD~1',
      'HEAD^^',
      'HEAD^10',
      'abc123',
      'ABCDEF1',
      ' HEAD',
    ],
    ...['HEAD\n', 'HEAD:package-lock.json', 'a'.repeat(65), 'main@{u}'],
  ])('refuses %j as a commit', async (commit) => {
    const git = createGit(process.cwd());
    await expect(git.show(commit, 'package.json')).rejects.toThrow('not a commit');
    await expect(git.changedLockfiles('HEAD', commit)).rejects.toThrow('not a commit');
    await expect(git.changedLockfiles(commit, 'HEAD')).rejects.toThrow('not a commit');
  });

  it.each(['', '-x', '--fork-point', 'a\nb', 'a b', 'a..b', 'a:b', 'a^{tree}', '@{u}', 'a\0b'])(
    'refuses %j as a branch',
    async (branch) => {
      await expect(createGit(process.cwd()).mergeBase(branch)).rejects.toThrow('not a branch');
    },
  );

  it('fails with a plain sentence outside of a repository', async () => {
    const git = createGit(temporaryFolder());
    await expect(git.show('HEAD', 'a')).rejects.toThrow('git could not read this repository');
    await expect(git.changedLockfiles('HEAD^', 'HEAD')).rejects.toThrow(GitError);
  });
});

describe('a repository that wants to run a program', () => {
  it('runs none of them', async () => {
    const { root, first, second } = history();
    const markers = path.join(temporaryFolder(), 'markers');
    writeFiles(markers, { 'made-by-the-test': '' });
    const program = path.join(temporaryFolder(), 'program');
    writeFiles(path.dirname(program), { program: `#!/bin/sh\ntouch "${markers}/$$"\ncat "$1"\n` });
    chmodSync(program, 0o755);
    commit(root, { '.gitattributes': '* diff=evil filter=evil\n' });
    for (const [key, value] of [
      ['core.fsmonitor', program],
      ['core.pager', program],
      ['core.editor', program],
      ['core.sshCommand', program],
      ['core.alternateRefsCommand', program],
      ['core.askPass', program],
      ['credential.helper', program],
      ['diff.external', program],
      ['diff.evil.command', program],
      ['diff.evil.textconv', program],
      ['filter.evil.smudge', program],
      ['filter.evil.clean', program],
      ['filter.evil.process', program],
      ['pager.diff-tree', program],
      ['pager.cat-file', program],
      ['alias.cat-file', `!${program}`],
      ['alias.diff-tree', `!${program}`],
      ['core.hooksPath', path.dirname(program)],
      ['extensions.partialClone', 'origin'],
      ['remote.origin.url', `ext::${program}`],
      ['remote.origin.promisor', 'true'],
      ['remote.origin.uploadpack', program],
      ['protocol.ext.allow', 'always'],
    ] as const) {
      git(root, 'config', key, value);
    }
    const missing = 'a'.repeat(40);
    // Without protection git does run them. Otherwise this test would prove nothing.
    for (const command of [['diff', first, second], ['status'], ['cat-file', '-t', missing]]) {
      const before = readdirSync(markers).length;
      spawnSync('git', ['-C', root, ...command]);
      expect([command[0], readdirSync(markers).length > before]).toEqual([command[0], true]);
    }
    const ran = readdirSync(markers).length;
    const access = createGit(root);
    expect(await access.changedLockfiles(first, second)).toHaveLength(4);
    expect(await access.show(first, 'package-lock.json')).toBe('1');
    expect(await access.mergeBase('main')).toMatch(/^[0-9a-f]{40}$/);
    await expect(access.changedLockfiles(missing, second)).rejects.toThrow(GitError);
    await expect(access.show(missing, 'package-lock.json')).rejects.toThrow(GitError);
    expect(readdirSync(markers)).toHaveLength(ran);
  });
});
