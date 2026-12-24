/**
 * Real releases with expectations that were written before an engine ran. `--check` exits with 1
 * when the wrong cases are not exactly those of `bench/known-failures.json`. Without it the rows go to `bench/results/t3.json`. `--pin` adds the hash of
 * versions that `integrity.json` does not hold yet.
 */
import { fileURLToPath } from 'node:url';
import { LIMITS } from '../../src/product.ts';
import { exitCodeOf, loadEngine, notice } from '../engine.ts';
import { readKnown, surprises } from '../known.ts';
import { resultsFile, TARBALLS } from '../paths.ts';
import { publishedIntegrity } from '../published.ts';
import { inParallel, pinnedRegistry } from '../registry.ts';
import { stamp } from '../stamp.ts';
import { writeJson } from '../write.ts';
import { neededVersions, pinsFrom, readCases, readDetails, readIntegrity } from './cases.ts';
import { loadCase, releaseLines, releaseResults, runCase } from './releases.ts';

const DOWNLOADS = 8;

async function pinMissing(): Promise<number> {
  const known = readIntegrity();
  const needed = neededVersions(readCases());
  const entries = await inParallel(needed, DOWNLOADS, async (key) => {
    const cut = key.lastIndexOf('@');
    const value = known[key] ?? (await publishedIntegrity(key.slice(0, cut), key.slice(cut + 1)));
    return [key, value] as const;
  });
  writeJson(
    fileURLToPath(new URL('./integrity.json', import.meta.url)),
    Object.fromEntries(entries),
  );
  process.stdout.write(`pinned ${entries.length} versions\n`);
  return 0;
}

async function main(check: boolean): Promise<number> {
  const engine = await loadEngine();
  const integrity = readIntegrity();
  const cases = readCases();
  const details = readDetails();
  const registry = pinnedRegistry(pinsFrom(integrity), TARBALLS);
  const pairs = await inParallel(cases, DOWNLOADS, async (one) => ({
    one,
    pair: await loadCase(registry, one, integrity),
  }));
  const options = { now: () => performance.now(), budgetMs: LIMITS.analysisMs };
  const rows = pairs.map(({ one, pair }) => runCase(engine, one, pair, options, details[one.id]));
  const results = releaseResults(stamp(), rows);
  process.stdout.write(`real releases: ${results.correct} of ${rows.length}\n`);
  const why = notice(engine);
  if (why !== null) process.stdout.write(`${why}\n`);
  if (engine.complete || !check) process.stdout.write(releaseLines(rows));
  if (!check) {
    const file = resultsFile('t3', engine.complete);
    writeJson(file, results);
    process.stdout.write(`wrote ${file}\n`);
    return 0;
  }
  const wrong = surprises(
    readKnown('t3'),
    rows.filter((one) => !one.correct),
  );
  if (engine.complete) process.stderr.write(wrong.map((one) => `releases: ${one}\n`).join(''));
  return exitCodeOf(engine, wrong.length);
}

process.exitCode = process.argv.includes('--pin')
  ? await pinMissing()
  : await main(process.argv.includes('--check'));
