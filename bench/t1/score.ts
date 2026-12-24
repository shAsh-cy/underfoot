import type { Comparison } from '../compare.ts';
import type { PlantedResults, Score, Stamp } from '../contract.ts';
import type { Failure } from '../known.ts';
import { share } from '../write.ts';
import type { PlantedCase } from './generate.ts';

export interface Outcome {
  readonly planted: Pick<PlantedCase, 'id' | 'change' | 'shape'>;
  readonly comparison: Comparison;
}

const sum = (outcomes: readonly Outcome[], pick: (one: Comparison) => number): number =>
  outcomes.reduce((total, one) => total + pick(one.comparison), 0);

/**
 * Precision and recall count findings: changed units and lines that reach them. A group in which
 * nothing is planted has a recall of 1 by definition, and there precision is what counts.
 */
export function scoreOf(name: string, outcomes: readonly Outcome[]): Score {
  const found = sum(outcomes, (one) => one.found);
  const missed = sum(outcomes, (one) => one.missed);
  const invented = sum(outcomes, (one) => one.invented);
  return {
    name,
    cases: outcomes.length,
    correct: outcomes.filter((one) => one.comparison.problems.length === 0).length,
    missed,
    invented,
    precision: share(found, found + invented),
    recall: share(found, found + missed),
  };
}

function grouped(outcomes: readonly Outcome[], key: 'change' | 'shape'): readonly Score[] {
  return [...Map.groupBy(outcomes, (one) => one.planted[key])].map(([name, group]) =>
    scoreOf(name, group),
  );
}

export function plantedResults(stamp: Stamp, outcomes: readonly Outcome[]): PlantedResults {
  return {
    stamp,
    total: scoreOf('all', outcomes),
    byChange: grouped(outcomes, 'change'),
    byShape: grouped(outcomes, 'shape'),
    failures: wrongOnes(outcomes).map(({ id, problems }) => ({ id, why: problems.join('; ') })),
  };
}

const line = ({ name, cases, correct, precision, recall }: Score): string =>
  `  ${name.padEnd(22)} ${correct} of ${cases}, precision ${precision}, recall ${recall}\n`;

export function plantedSummary(results: PlantedResults, outcomes: readonly Outcome[]): string {
  const { total, byChange, byShape } = results;
  const naming = outcomes.filter((one) => one.comparison.namingOnly).length;
  return [
    `planted pairs: ${total.correct} of ${total.cases}\n`,
    ...[...byChange, ...byShape].map(line),
    naming === 0 ? '' : `  ${naming} cases differ only in the name of a unit\n`,
  ].join('');
}

/** The cases with a wrong answer, in the form that the list of known failures has. */
export const wrongOnes = (outcomes: readonly Outcome[]): readonly Failure[] =>
  outcomes
    .filter(({ comparison }) => comparison.problems.length > 0)
    .map(({ planted, comparison }) => ({ id: planted.id, problems: comparison.problems }));
