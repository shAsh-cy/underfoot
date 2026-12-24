import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { installLocked } from '../../bench/install.ts';

const root = mkdtempSync(path.join(tmpdir(), 'bench-install-'));
const [folder, lockfile] = [path.join(root, 'work'), path.join(root, 'lock.json')];
afterAll(() => rmSync(root, { recursive: true, force: true }));

const manifests = new Map([
  ['package.json', { name: 'empty', private: true as const, workspaces: ['one'] }],
  ['one/package.json', { name: 'one', private: true as const }],
]);
const lockOf = (name: string): string =>
  JSON.stringify({
    name,
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': { name, workspaces: ['one'] },
      'node_modules/one': { resolved: 'one', link: true },
      one: {},
    },
  });

describe('installing a lockfile', () => {
  it('writes the manifests, installs once, and again when the lockfile changes', async () => {
    writeFileSync(lockfile, lockOf('empty'));
    await installLocked(folder, lockfile, manifests);
    expect(JSON.parse(readFileSync(path.join(folder, 'one/package.json'), 'utf8'))).toEqual({
      name: 'one',
      private: true,
    });
    expect(existsSync(path.join(folder, 'node_modules/one'))).toBe(true);
    rmSync(path.join(folder, 'node_modules'), { recursive: true });
    await installLocked(folder, lockfile, manifests);
    expect(existsSync(path.join(folder, 'node_modules'))).toBe(false);
    writeFileSync(lockfile, `${lockOf('empty')}\n`);
    await installLocked(folder, lockfile, manifests);
    expect(existsSync(path.join(folder, 'node_modules/one'))).toBe(true);
  }, 60_000);
});
