import type { LoadedPair, Registry } from '../../src/acquire/contract.ts';
import { loadPair } from '../../src/acquire/pair.ts';
import type { AnalyzeOptions } from '../../src/core/model.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { compare, type Details } from '../compare.ts';
import type { ReleaseResults, ReleaseRow, Stamp } from '../contract.ts';
import { type Engine, resultOf } from '../engine.ts';
import { type Integrity, type ReleaseCase, requestFor } from './cases.ts';

export const loadCase = (
  registry: Registry,
  one: ReleaseCase,
  integrity: Integrity,
): Promise<LoadedPair> => loadPair(registry, requestFor(one, integrity));

function rowOf(one: ReleaseCase, result: PackageResult, details: Details): ReleaseRow {
  const { problems } = compare(one.expect, result, details);
  const { behaviour } = one;
  return {
    id: one.id,
    package: one.package,
    from: one.from,
    to: one.to,
    expected: one.expect.kind,
    actual: result.kind,
    correct: problems.length === 0,
    problems,
    changed: result.changed.map((unit) => unit.id),
    behaviour: behaviour === null ? null : { before: behaviour.before, after: behaviour.after },
    note: one.note,
  };
}

export function runCase(
  engine: Pick<Engine, 'analyze'>,
  one: ReleaseCase,
  pair: LoadedPair,
  options: AnalyzeOptions,
  details: Details = {},
): ReleaseRow {
  const consumer = { kind: 'files', files: [one.consumer], aliases: [] } as const;
  try {
    return rowOf(one, resultOf(engine, { ...pair, consumer }, options), details);
  } catch (error) {
    throw new Error(`the engine stopped at ${one.id}`, { cause: error });
  }
}

export const releaseResults = (stamp: Stamp, cases: readonly ReleaseRow[]): ReleaseResults => ({
  stamp,
  correct: cases.filter((one) => one.correct).length,
  cases,
});

export const releaseLines = (rows: readonly ReleaseRow[]): string =>
  rows
    .flatMap(({ id, correct, expected, problems }) => [
      `  ${correct ? 'ok   ' : 'wrong'} ${id} (${expected})\n`,
      ...problems.map((problem) => `          ${problem}\n`),
    ])
    .join('');
