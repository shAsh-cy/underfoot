import type { RealityResults, Stamp } from '../contract.ts';
import { share } from '../write.ts';
import type { RealityOutcome } from './reality.ts';

/**
 * Module-level code explains nearly everything that runs on import, so the functions that ran
 * because the script called something are counted on their own as well.
 */
export interface DetailedReality extends RealityResults {
  readonly byCalls: {
    readonly executed: number;
    readonly hit: number;
    readonly recall: number;
  };
}

const sum = (values: readonly number[]): number => values.reduce((total, one) => total + one, 0);

export function realityResults(stamp: Stamp, outcomes: readonly RealityOutcome[]): DetailedReality {
  const rows = outcomes.map((one) => one.row);
  const executed = sum(rows.map((row) => row.executed));
  const called = sum(outcomes.map((one) => one.onUse.executed));
  const hit = sum(outcomes.map((one) => one.onUse.hit));
  return {
    stamp,
    recall: share(sum(rows.map((row) => row.hit)), executed),
    tightness: share(executed, sum(rows.map((row) => row.reached))),
    byCalls: { executed: called, hit, recall: share(hit, called) },
    packages: rows,
  };
}

function rowLine({ row, onUse }: RealityOutcome): string {
  const name = `${row.package}@${row.version}`.padEnd(32);
  const calls = `by calls ${onUse.hit} of ${onUse.executed}`;
  return `  ${name} ${row.hit} of ${row.executed}, ${calls}, reached ${row.reached}`;
}

export function realitySummary(
  results: DetailedReality,
  outcomes: readonly RealityOutcome[],
): string {
  const { packages, recall, tightness, byCalls } = results;
  const misses = packages.flatMap((row) => row.misses);
  const causes = [...Map.groupBy(misses, (miss) => miss.cause)]
    .map(([cause, group]) => [cause, group.length] as const)
    .sort(([, one], [, two]) => two - one);
  const wrappers = sum(outcomes.map((one) => one.wrappers));
  return [
    ...outcomes.map(rowLine),
    ...causes.map(([cause, count]) => `  missed ${count}: ${cause}`),
    `  functions that ran by a call: recall ${byCalls.recall}, ${byCalls.hit} of ${byCalls.executed}`,
    `  module wrappers left out: ${wrappers}`,
    `reality: recall ${recall}, tightness ${tightness}, ${packages.length} packages`,
    '',
  ].join('\n');
}
