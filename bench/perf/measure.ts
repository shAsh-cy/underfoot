/**
 * One measurement in a process of its own, so that no run finds code that another run has
 * warmed up. `analysis` prints the stages and the files that were read, `parser` the floor.
 */
import { readFileSync } from 'node:fs';
import { LIMITS } from '../../src/product.ts';
import { usualMode } from '../baseline/entry.ts';
import { loadEngine } from '../engine.ts';
import { TARBALLS } from '../paths.ts';
import { patientFetch, pinnedRegistry } from '../registry.ts';
import { pinsOf } from '../t4/pairs.ts';
import type { FilesRead, Job } from './jobs.ts';
import {
  processClock,
  timedAnalysis,
  timedLoad,
  timedParse,
  timedWalk,
  usesOfExports,
} from './stages.ts';

const options = { now: () => performance.now(), budgetMs: LIMITS.analysisMs };

async function analysis({ pair }: Job): Promise<unknown> {
  const engine = await loadEngine();
  const { loaded, times } = await timedLoad(pair, patientFetch, processClock);
  const { result, times: stages } = timedAnalysis(engine, loaded, options, processClock);
  const uses = usesOfExports(result, usualMode(loaded.after));
  const before = timedWalk(engine, loaded.before, uses, options, processClock);
  const after = timedWalk(engine, loaded.after, uses, options, processClock);
  const read: FilesRead = { before: [...before.files], after: [...after.files] };
  return { times: { ...times, ...stages, walk: after.walk }, read, result: result.kind };
}

async function parser({ pair, read }: Job): Promise<unknown> {
  const { load } = pinnedRegistry(pinsOf([pair]), TARBALLS);
  const name = pair.package;
  const before = await load({ name, version: pair.from, integrity: pair.fromIntegrity });
  const after = await load({ name, version: pair.to, integrity: pair.toIntegrity });
  const sources = [
    ...read.before.map((file) => [file, before.files.get(file) ?? ''] as const),
    ...read.after.map((file) => [file, after.files.get(file) ?? ''] as const),
  ];
  const characters = sources.reduce((sum, [, text]) => sum + text.length, 0);
  return { times: timedParse(sources, processClock), files: sources.length, characters };
}

const job = JSON.parse(readFileSync(0, 'utf8')) as Job;
const answer = await (job.part === 'analysis' ? analysis(job) : parser(job));
process.stdout.write(JSON.stringify(answer));
