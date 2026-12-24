/**
 * Yield: every export of adjacent releases, as if it were the only one used. The crude graph
 * runs on the same pairs. `--pairs 60` takes an even sample of the list. `--minutes 30` stops when
 * the time is over, and `--workers 2` leaves room for other work.
 */
import { cpus } from 'node:os';
import { loadEngine, notice } from '../engine.ts';
import { resultsFile, TARBALLS } from '../paths.ts';
import { inParallel, pinnedRegistry } from '../registry.ts';
import { stamp } from '../stamp.ts';
import { writeJson } from '../write.ts';
import { runCrew } from './crew.ts';
import { pinsOf, readPairs, sample, spread } from './pairs.ts';
import { numberAfter, yieldSummary } from './report.ts';
import { type Outcome, yieldResults } from './yield.ts';

const DOWNLOADS = 12;
const MOST_WORKERS = 4;
const JOB_MS = 180_000;

const engine = await loadEngine();
const args = process.argv.slice(2);
const all = readPairs().pairs;
const pairs = spread(sample(all, numberAfter(args, '--pairs')));
const pins = pinsOf(pairs);
const registry = pinnedRegistry(pins, TARBALLS);
/** A download that fails here fails again in its worker, which reports it for the pair. */
await inParallel(pins, DOWNLOADS, async (pin) => {
  await registry.load(pin).catch(() => null);
});
process.stderr.write(`${pins.length} tarballs are in the cache\n`);
const end = performance.now() + numberAfter(args, '--minutes') * 60_000;
const outcomes = await runCrew<(typeof pairs)[number], Outcome>(
  pairs,
  {
    script: new URL('./worker.ts', import.meta.url),
    workers: Math.min(MOST_WORKERS, Math.max(1, cpus().length - 1), numberAfter(args, '--workers')),
    jobMs: JOB_MS,
    isOver: () => performance.now() >= end,
  },
  (why) => ({ status: 'failed', why }),
);
const results = yieldResults(stamp(), pairs, outcomes, all.length);
process.stdout.write(yieldSummary(results));
const why = notice(engine);
if (why !== null) process.stdout.write(`${why}\n`);
const file = resultsFile('t4', engine.complete);
writeJson(file, results);
process.stdout.write(`wrote ${file}\n`);
