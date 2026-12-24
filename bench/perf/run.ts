/**
 * Performance: the stages of one analysis and the ratio to the parser alone, for a fixed list
 * of packages. Runs one process at a time, so that nothing competes for the processor.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadEngine, notice } from '../engine.ts';
import { resultsFile, TARBALLS } from '../paths.ts';
import { pinnedRegistry } from '../registry.ts';
import { stamp } from '../stamp.ts';
import { type PinnedPair, pinsOf } from '../t4/pairs.ts';
import { writeJson } from '../write.ts';
import type { AnalysisAnswer, Job, ParserAnswer } from './jobs.ts';
import {
  type Failure,
  type PerfRow,
  perfResults,
  perfSummary,
  rowOf,
  type Timings,
} from './stats.ts';

const RUNS = 5;
const TIMEOUT_MS = 180_000;

const here = (file: string): string => fileURLToPath(new URL(file, import.meta.url));

function measure<T>(job: Job): T {
  const child = spawnSync(process.execPath, [here('./measure.ts')], {
    input: JSON.stringify(job),
    encoding: 'utf8',
    timeout: TIMEOUT_MS,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (child.status !== 0) throw new Error(`${job.pair.package}: ${child.stderr}`);
  return JSON.parse(child.stdout) as T;
}

function rowFor(pair: PinnedPair): PerfRow {
  const runs: Timings[] = [];
  let about = { files: 0, kilobytes: 0, result: '' };
  for (let run = 0; run < RUNS; run += 1) {
    const nothing = { before: [], after: [] };
    const analysis = measure<AnalysisAnswer>({ part: 'analysis', pair, read: nothing });
    if (analysis.read.after.length === 0) throw new Error(`nothing was read: ${analysis.result}`);
    const parser = measure<ParserAnswer>({ part: 'parser', pair, read: analysis.read });
    const kilobytes = Math.round(parser.characters / 1000);
    about = { files: parser.files, kilobytes, result: analysis.result };
    runs.push({ ...analysis.times, ...parser.times });
  }
  return rowOf({ package: pair.package, from: pair.from, to: pair.to, ...about }, runs);
}

const pairs = JSON.parse(readFileSync(here('./packages.json'), 'utf8')) as readonly PinnedPair[];
const pins = pinsOf(pairs);
await Promise.all(pins.map(pinnedRegistry(pins, TARBALLS).load));
const rows: PerfRow[] = [];
const failed: Failure[] = [];
for (const pair of pairs) {
  try {
    rows.push(rowFor(pair));
  } catch (error) {
    failed.push({ package: pair.package, why: error instanceof Error ? error.message : '' });
  }
}
const results = perfResults(stamp(), RUNS, rows, failed);
process.stdout.write(perfSummary(results));
const engine = await loadEngine();
const why = notice(engine);
if (why !== null) process.stdout.write(`${why}\n`);
const file = resultsFile('perf', engine.complete);
writeJson(file, results);
process.stdout.write(`wrote ${file}\n`);
