import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DiffLockfile, Git, Repository } from '../../src/node/contract.ts';

export type Files = Readonly<Record<string, string | null>>;

/** A git repository in a temporary folder. It reads no configuration of the machine. */
export class TestRepository {
  readonly root = mkdtempSync(path.join(tmpdir(), 'repository-'));

  constructor() {
    this.git('init', '--quiet', '--initial-branch=main');
  }

  git(...args: readonly string[]): string {
    const who = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];
    const signing = ['-c', 'commit.gpgsign=false'];
    return execFileSync('git', [...who, ...signing, ...args], {
      cwd: this.root,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  }

  write(files: Files): void {
    for (const [name, text] of Object.entries(files)) {
      const target = path.join(this.root, name);
      mkdirSync(path.dirname(target), { recursive: true });
      if (text === null) rmSync(target, { force: true });
      else writeFileSync(target, text);
    }
  }

  commit(message: string, files: Files): void {
    this.write(files);
    this.git('add', '--all');
    this.git('commit', '--quiet', '--allow-empty', '--message', message);
  }

  /** The state that the checkout step leaves: a merge commit of the base and the pull request. */
  static forPullRequest(base: Files, change: Files): TestRepository {
    const repository = new TestRepository();
    repository.commit('Base', base);
    repository.git('checkout', '--quiet', '-b', 'dependabot/update');
    repository.commit('Update a package', change);
    repository.git('checkout', '--quiet', 'main');
    repository.commit('Another change on main', { 'README.md': 'text' });
    repository.git('checkout', '--quiet', '--detach');
    repository.git('merge', '--quiet', '--no-ff', '--message', 'Merge', 'dependabot/update');
    return repository;
  }

  remove(): void {
    rmSync(this.root, { recursive: true, force: true });
  }
}

/** Small stand-ins for the real modules of `src/node`, over the same contract. */
export const gitAt = (root: string): Git => {
  const git = (...args: readonly string[]): string =>
    execFileSync('git', [...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  return {
    changedLockfiles: async (from, to) =>
      git('diff', '--name-only', from, to)
        .split('\n')
        .filter((name) => /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/.test(name)),
    show: async (commit, file) => {
      try {
        return git('show', `${commit}:${file}`);
      } catch {
        return null;
      }
    },
    mergeBase: async (branch) => git('merge-base', branch, 'HEAD').trim(),
  };
};

export async function readRepository(root: string): Promise<Repository> {
  const names = readdirSync(root, { recursive: true, encoding: 'utf8' });
  const files = names
    .filter((name) => /\.[jt]sx?$/.test(name) && !name.startsWith('.git'))
    .map((name) => ({ path: name, text: readFileSync(path.join(root, name), 'utf8') }));
  return { files, aliases: [], refused: [] };
}

type Versions = Readonly<Record<string, string>>;

/** A lockfile of a made-up format: one object with a version for each name. */
export const lockfile = (versions: Versions): string => JSON.stringify(versions);

export const diffLockfile: DiffLockfile = (file, before, after) => {
  if (file.endsWith('yarn.lock')) {
    const why = 'yarn.lock is not supported yet';
    return { bumps: [], skipped: [{ name: file, from: null, to: null, why }] };
  }
  const [old, now] = [before, after].map((text) => JSON.parse(text ?? '{}') as Versions);
  const bumps = Object.entries(now ?? {}).flatMap(([name, to]) => {
    const from = old?.[name];
    if (from === undefined || from === to) return [];
    return [{ lockfile: file, name, from, to, fromIntegrity: null, toIntegrity: null, pins: null }];
  });
  return { bumps, skipped: [] };
};
