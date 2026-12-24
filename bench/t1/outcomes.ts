import type { AnalyzeOptions } from '../../src/core/model.ts';
import { type Comparison, compare, type Expectation } from '../compare.ts';
import { type Engine, resultOf } from '../engine.ts';
import type { PlantedCase } from './generate.ts';
import type { Outcome } from './score.ts';

/** An engine that throws has missed everything in this case, and the other cases still count. */
function stopped(wanted: Expectation, error: unknown): Comparison {
  const lines = wanted.callSites.filter((one) => one.reach !== 'none').length;
  const why = error instanceof Error ? error.message : String(error);
  return {
    problems: [`the engine stopped: ${why}`],
    namingOnly: false,
    found: 0,
    missed: lines + (wanted.changed?.length ?? 0),
    invented: 0,
  };
}

function outcomeOf(
  engine: Pick<Engine, 'analyze'>,
  planted: PlantedCase,
  options: AnalyzeOptions,
): Outcome {
  const { before, after, app, expect } = planted;
  const consumer = { kind: 'files', files: [app], aliases: [] } as const;
  const input = { before, after, consumer, dependencies: [], dependencyChanges: [] };
  const only = expect.changed?.length === 1 ? (expect.changed[0] ?? null) : null;
  const callSites = expect.sites.map(({ line, reach }) => ({
    line,
    reach,
    changed: reach === 'none' ? null : only,
  }));
  const wanted = { kind: expect.kind, changed: expect.changed, callSites };
  const details = { change: expect.kind === 'unchanged' ? null : expect.change };
  try {
    return { planted, comparison: compare(wanted, resultOf(engine, input, options), details) };
  } catch (error) {
    return { planted, comparison: stopped(wanted, error) };
  }
}

export const outcomesOf = (
  engine: Pick<Engine, 'analyze'>,
  cases: readonly PlantedCase[],
  options: AnalyzeOptions,
): readonly Outcome[] => cases.map((one) => outcomeOf(engine, one, options));
