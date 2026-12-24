import type { Stamp } from '../contract.ts';
import { rounded } from '../write.ts';

export interface Spread {
  readonly median: number;
  readonly min: number;
  readonly max: number;
}

/**
 * Milliseconds of one run in fresh processes. `fetch` to `walk` are on the wall clock.
 * `read` holds the parser, `graph` holds the walk, and `walk` is the walk alone.
 */
export interface Timings {
  readonly fetch: number;
  readonly unpack: number;
  readonly parse: number;
  readonly read: number;
  readonly hash: number;
  readonly graph: number;
  readonly walk: number;
  /** Processor time of the whole analysis, over all threads of the process. */
  readonly analysisCpu: number;
  /** Processor time of the parser alone on the files that the analysis read. */
  readonly parseCpu: number;
}

export interface PerfRow {
  readonly package: string;
  readonly from: string;
  readonly to: string;
  /** Files read in both versions together, and their size. */
  readonly files: number;
  readonly kilobytes: number;
  readonly result: string;
  readonly timings: Readonly<Record<keyof Timings, Spread>>;
  /** Analysis over parser, processor time, pair by pair. */
  readonly ratio: Spread;
}

export interface Failure {
  readonly package: string;
  readonly why: string;
}

export interface PerfResults {
  readonly stamp: Stamp;
  readonly runs: number;
  /** Median of the packages' own medians, with the best and the worst package. */
  readonly ratio: Spread;
  readonly packages: readonly PerfRow[];
  /** Packages that gave no measurement. They are in no median. */
  readonly failed: readonly Failure[];
}

const KEYS: readonly (keyof Timings)[] = [
  'fetch',
  'unpack',
  'parse',
  'read',
  'hash',
  'graph',
  'walk',
  'analysisCpu',
  'parseCpu',
];

export function spreadOf(values: readonly number[]): Spread {
  if (values.length === 0) throw new Error('nothing was measured');
  const sorted = [...values].sort((one, two) => one - two);
  const at = (index: number): number => sorted[index] ?? 0;
  const half = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? at(half) : (at(half - 1) + at(half)) / 2;
  return { median: rounded(median), min: rounded(at(0)), max: rounded(at(sorted.length - 1)) };
}

export function rowOf(
  about: Omit<PerfRow, 'timings' | 'ratio'>,
  runs: readonly Timings[],
): PerfRow {
  const timings = Object.fromEntries(
    KEYS.map((key) => [key, spreadOf(runs.map((run) => run[key]))]),
  ) as PerfRow['timings'];
  return { ...about, timings, ratio: spreadOf(runs.map((run) => run.analysisCpu / run.parseCpu)) };
}

export const perfResults = (
  stamp: Stamp,
  runs: number,
  packages: readonly PerfRow[],
  failed: readonly Failure[],
): PerfResults => ({
  stamp,
  runs,
  ratio: spreadOf(packages.map((row) => row.ratio.median)),
  packages,
  failed,
});

const spread = ({ median, min, max }: Spread, digits: number): string =>
  `${median.toFixed(digits)} (${min.toFixed(digits)} to ${max.toFixed(digits)})`;

function rowLines(row: PerfRow): readonly string[] {
  const stages = KEYS.map((key) => `${key} ${spread(row.timings[key], 0)}`);
  return [
    `  ${row.package} ${row.from} to ${row.to}: ${row.files} files, ${row.kilobytes} kB, ${row.result}`,
    `    ${stages.slice(0, 4).join(', ')}`,
    `    ${stages.slice(4).join(', ')}`,
    `    analysis over parser: ${spread(row.ratio, 1)}`,
  ];
}

export const perfSummary = ({ packages, ratio, runs, failed }: PerfResults): string =>
  [
    ...packages.flatMap(rowLines),
    ...failed.map((one) => `  ${one.package} was not measured: ${one.why}`),
    `perf: analysis over parser ${spread(ratio, 1)} for ${packages.length} packages, ${runs} runs, in milliseconds of fresh processes`,
    '',
  ].join('\n');
