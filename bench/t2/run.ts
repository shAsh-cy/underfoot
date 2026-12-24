/**
 * Reality check: runs a documented use of real packages with V8 coverage and asks whether the
 * static graph reaches every function that ran. This runs third-party code, see `sandbox.ts`.
 * `--lock` resolves the lockfile again after a package was added.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Use } from '../../src/core/model.ts';
import { LIMITS } from '../../src/product.ts';
import { type Engine, loadEngine, notice } from '../engine.ts';
import { installLocked, type Manifests, writeLockfile } from '../install.ts';
import { CACHE, resultsFile, TARBALLS } from '../paths.ts';
import { inParallel, pinnedRegistry } from '../registry.ts';
import { canCover, runSandboxed } from '../sandbox.ts';
import { stamp } from '../stamp.ts';
import { writeJson } from '../write.ts';
import { type CoverageReport, countsIn, type Executed, executedIn } from './coverage.ts';
import { distinct, locate } from './locate.ts';
import { closureOf, type Lockfile, pinAt } from './lockfile.ts';
import {
  handWrittenUses,
  importsOnly,
  manifestOf,
  type RealityPackage,
  readPackages,
  readScript,
} from './manifest.ts';
import { compareReality, type RealityOutcome } from './reality.ts';
import { realityResults, realitySummary } from './report.ts';

const LOCKFILE = fileURLToPath(new URL('./package-lock.json', import.meta.url));
const FOLDER = path.join(CACHE, 't2');

async function coverageOf(name: string, text: string): Promise<ReturnType<typeof countsIn>> {
  const script = path.join(FOLDER, 'scripts', name);
  writeFileSync(script, text);
  const coverage = mkdtempSync(path.join(CACHE, 'coverage-'));
  try {
    await runSandboxed({ script, folder: FOLDER, coverage });
    const reports = readdirSync(coverage).map(
      (file) => JSON.parse(readFileSync(path.join(coverage, file), 'utf8')) as CoverageReport,
    );
    if (reports.length === 0) throw new Error(`no coverage was written for ${name}`);
    return countsIn(reports, FOLDER);
  } finally {
    rmSync(coverage, { recursive: true, force: true });
  }
}

async function execute(one: RealityPackage): Promise<readonly Executed[]> {
  const text = readScript(one);
  const whole = await coverageOf(one.script, text);
  const importing = await coverageOf(`import-only-${one.script}`, importsOnly(text));
  return executedIn(whole, importing);
}

function usesOf(engine: Engine, one: RealityPackage): readonly Use[] {
  if (engine.scan === null) return handWrittenUses(one);
  const files = [{ path: one.script, text: readScript(one) }];
  return engine.scan({ kind: 'files', files, aliases: [] }, one.name).uses;
}

async function check(engine: Engine, lock: Lockfile, one: RealityPackage): Promise<RealityOutcome> {
  const executed = await execute(one);
  const places = closureOf(lock, one.name);
  const pins = places.map((place) => pinAt(lock, place));
  const loaded = await inParallel(pins, 4, pinnedRegistry(pins, TARBALLS).load);
  const ran = locate(executed, lock, new Map(places.map((place, at) => [place, loaded[at]])));
  const packages = distinct(loaded);
  const options = { now: () => performance.now(), budgetMs: LIMITS.analysisMs };
  return compareReality(engine, { packages, uses: usesOf(engine, one), ran }, options);
}

async function main(): Promise<number> {
  const packages = readPackages();
  const manifests: Manifests = new Map([['package.json', manifestOf(packages)]]);
  if (process.argv.includes('--lock')) {
    await writeLockfile(path.join(CACHE, 't2-lock'), LOCKFILE, manifests);
    process.stdout.write('wrote bench/t2/package-lock.json\n');
    return 0;
  }
  if (!canCover()) {
    process.stderr.write('reality: this Node has no --allow-inspector, use Node 26\n');
    return 1;
  }
  await installLocked(FOLDER, LOCKFILE, manifests);
  mkdirSync(path.join(FOLDER, 'scripts'), { recursive: true });
  const lock = JSON.parse(readFileSync(LOCKFILE, 'utf8')) as Lockfile;
  const engine = await loadEngine();
  const outcomes = await inParallel(packages, 2, (one) => check(engine, lock, one));
  const results = realityResults(stamp(), outcomes);
  process.stdout.write(realitySummary(results, outcomes));
  const why = notice(engine);
  if (why !== null) process.stdout.write(`${why}\n`);
  const file = resultsFile('t2', engine.complete);
  writeJson(file, results);
  process.stdout.write(`wrote ${file}\n`);
  return 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  const why = error instanceof Error ? error.message : String(error);
  process.stderr.write(`reality: ${why}\n`);
  process.exitCode = 1;
}
