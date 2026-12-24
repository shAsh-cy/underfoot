/**
 * The only place that loads the engine for a measurement. A module that is missing, or that is
 * still a stub, is replaced by the crude baseline, and `complete` says so.
 */
import { existsSync } from 'node:fs';
import { analyze } from '../src/core/analyze.ts';
import type {
  Analyze,
  AnalyzeInput,
  AnalyzeOptions,
  BuildGraph,
  FindUses,
  ReachFrom,
} from '../src/core/model.ts';
import type { PackageResult } from '../src/core/result.ts';
import { crudeAnalyze } from './baseline/analyze.ts';
import { crudeGraph, crudeReach } from './baseline/graph.ts';
import { crudeUses } from './baseline/uses.ts';

export interface Engine {
  /** False while a part of the real engine is missing. Results are then not evidence. */
  readonly complete: boolean;
  readonly missing: readonly string[];
  readonly analyze: Analyze;
  readonly buildGraph: BuildGraph;
  readonly reachFrom: ReachFrom;
  readonly findUses: FindUses;
  /** Null when `findUses` is still a stub. Then uses that were written by hand are taken. */
  readonly scan: FindUses | null;
}

const PROBE = "import probe from 'probe';\nprobe();\n";

async function load<T>(file: string, name: string): Promise<T | null> {
  const url = new URL(`../src/core/${file}.ts`, import.meta.url);
  if (!existsSync(url)) return null;
  const loaded: unknown = await import(url.href);
  const value: unknown = Reflect.get(Object(loaded), name);
  return typeof value === 'function' ? (value as T) : null;
}

const crudeScan: FindUses = ({ files }, packageName) => ({
  uses: files.flatMap((file) => crudeUses(file, packageName)),
  typeUses: [],
  unparsed: [],
});

/** A scan that finds nothing in a file with one obvious use is a stub. */
export function isScan(findUses: FindUses): boolean {
  const files = [{ path: 'probe.mjs', text: PROBE }];
  return findUses({ kind: 'files', files, aliases: [] }, 'probe').uses.length > 0;
}

export async function loadEngine(): Promise<Engine> {
  const buildGraph = await load<BuildGraph>('graph', 'buildGraph');
  const reachFrom = await load<ReachFrom>('reach', 'reachFrom');
  const findUses = await load<FindUses>('consumer', 'findUses');
  const scan = findUses !== null && isScan(findUses) ? findUses : null;
  const parts = { buildGraph, reachFrom, findUses: scan };
  const missing = Object.entries(parts).flatMap(([name, part]) => (part === null ? [name] : []));
  const graphs = buildGraph !== null && reachFrom !== null;
  return {
    complete: missing.length === 0,
    missing,
    analyze: graphs ? analyze : crudeAnalyze,
    buildGraph: graphs ? buildGraph : crudeGraph,
    reachFrom: graphs ? reachFrom : crudeReach,
    findUses: scan ?? crudeScan,
    scan,
  };
}

/** One sentence for the console when the numbers are not yet about the real engine. */
export const notice = (engine: Engine): string | null =>
  engine.complete
    ? null
    : `notice: ${engine.missing.join(', ')} not there yet, so this ran with the crude engine. Its result does not count.`;

/** A check may fail only on results of the real engine. */
export const exitCodeOf = (engine: Pick<Engine, 'complete'>, wrong: number): number =>
  engine.complete && wrong > 0 ? 1 : 0;

/** Drives an analysis to its result. */
export function resultOf(
  engine: Pick<Engine, 'analyze'>,
  input: AnalyzeInput,
  options: AnalyzeOptions,
): PackageResult {
  const steps = engine.analyze(input, options);
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
  }
}
