/**
 * Runs both versions of every case that has a behaviour script and compares the output with what
 * was recorded. This runs third-party code, so it is not part of `make check`. `--lock` resolves
 * the lockfile again after a case was added.
 */
import { copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installLocked, type Manifests, writeLockfile } from '../install.ts';
import { CACHE } from '../paths.ts';
import { inParallel } from '../registry.ts';
import { runSandboxed } from '../sandbox.ts';
import { readCases } from './cases.ts';
import { type BehaviourRun, manifestsFor, runsOf } from './sides.ts';

const LOCKFILE = fileURLToPath(new URL('./package-lock.json', import.meta.url));
const SCRIPTS = fileURLToPath(new URL('./scripts', import.meta.url));

async function observe(folder: string, one: BehaviourRun): Promise<string> {
  const script = path.join(folder, one.folder, one.script);
  copyFileSync(path.join(SCRIPTS, one.script), script);
  return runSandboxed({ script, folder, coverage: null });
}

async function check(folder: string, manifests: Manifests): Promise<number> {
  await installLocked(folder, LOCKFILE, manifests);
  const runs = runsOf(readCases());
  const wrong = await inParallel(runs, 2, async (one) => {
    const actual = await observe(folder, one);
    if (actual === one.recorded) return 0;
    process.stderr.write(`behaviour: ${one.folder}: recorded ${one.recorded}, got ${actual}\n`);
    return 1;
  });
  const failed = wrong.filter((one) => one > 0).length;
  process.stdout.write(`behaviour: ${runs.length - failed} of ${runs.length} runs as recorded\n`);
  return failed === 0 ? 0 : 1;
}

const manifests = manifestsFor(readCases());
if (process.argv.includes('--lock')) {
  await writeLockfile(path.join(CACHE, 't3-lock'), LOCKFILE, manifests);
  process.stdout.write('wrote bench/t3/package-lock.json\n');
} else process.exitCode = await check(path.join(CACHE, 't3'), manifests);
