import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { canCover, networkGuard, runSandboxed, sandboxArguments } from '../../bench/sandbox.ts';

const root = mkdtempSync(path.join(tmpdir(), 'bench-sandbox-'));
const [folder, coverage] = [path.join(root, 'inside'), path.join(root, 'coverage')];
for (const one of [folder, coverage]) mkdirSync(one);
writeFileSync(path.join(root, 'secret.txt'), 'secret');
afterAll(() => rmSync(root, { recursive: true, force: true }));

function scriptOf(name: string, text: string): string {
  const file = path.join(folder, name);
  writeFileSync(file, text);
  return file;
}

/** Tries everything that a package must not be able to do, and prints what happened. */
const ATTEMPTS = `
const attempt = async (name, act) => {
  try { await act(); console.log(name + ': done'); } catch { console.log(name + ': refused'); }
};
const load = (name) => process.getBuiltinModule(name);
await attempt('read inside', () => load('fs').readFileSync(${JSON.stringify(folder)} + '/a.mjs'));
await attempt('read outside', () => load('fs').readFileSync(${JSON.stringify(root)} + '/secret.txt'));
await attempt('write', () => load('fs').writeFileSync(${JSON.stringify(folder)} + '/new.txt', ''));
await attempt('child', () => load('child_process').execFileSync(process.execPath, ['-v']));
await attempt('worker', () => new (load('worker_threads').Worker)('1', { eval: true }));
await attempt('network', () => fetch('http://127.0.0.1:9/', { signal: AbortSignal.timeout(500) }));
await attempt('environment', () => { if (!process.env.HOME && !process.env.USER) throw 0; });
`;

describe('the sandbox for third-party code', () => {
  it('asks for a namespace only where Node cannot turn the network off', () => {
    expect(networkGuard(true, () => false)).toEqual([]);
    expect(networkGuard(false, () => true)).toEqual(['unshare', '-rn']);
    expect(networkGuard(false, () => false)).toBeNull();
  });

  it('allows one folder to be read, and one to be written for coverage', () => {
    const request = { script: '/a/b.mjs', folder: '/a', coverage: null };
    expect(sandboxArguments(request)).toEqual([
      '--permission',
      '--no-warnings',
      '--allow-fs-read=/a',
      '/a/b.mjs',
    ]);
    const covered = sandboxArguments({ ...request, coverage: '/c' });
    expect(covered.filter((one) => one.startsWith('--allow-fs-write'))).toEqual([
      '--allow-fs-write=/c',
    ]);
    expect(covered.join(' ')).not.toMatch(/allow-(?:child|worker|addons|net|wasi)/);
  });

  it.runIf(networkGuard() !== null)('refuses everything but reading its folder', async () => {
    const script = scriptOf('a.mjs', ATTEMPTS);
    expect((await runSandboxed({ script, folder, coverage: null })).split('\n')).toEqual([
      'read inside: done',
      'read outside: refused',
      'write: refused',
      'child: refused',
      'worker: refused',
      'network: refused',
      'environment: refused',
    ]);
  });

  it.runIf(networkGuard() !== null && canCover())(
    'writes coverage and keeps the inspector closed',
    async () => {
      const text = `import { open } from 'node:inspector';
const { Session } = process.getBuiltinModule('inspector');
for (const act of [() => open(0), () => new Session()]) {
  try { act(); console.log('open'); } catch { console.log('refused'); }
}`;
      const script = scriptOf('b.mjs', text);
      const output = await runSandboxed({ script, folder, coverage });
      expect(output).toBe('refused\nrefused');
      expect(readdirSync(coverage)).toHaveLength(1);
    },
  );

  it.runIf(networkGuard() !== null)('fails when the script fails', async () => {
    const script = scriptOf('c.mjs', "throw new Error('broken');");
    await expect(runSandboxed({ script, folder, coverage: null })).rejects.toThrow('broken');
  });
});
