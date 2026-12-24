import { beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../bench/engine.ts';
import { generateCases, type PlantedCase } from '../../bench/t1/generate.ts';
import { outcomesOf } from '../../bench/t1/outcomes.ts';
import { plantedResults, plantedSummary, scoreOf, wrongOnes } from '../../bench/t1/score.ts';
import type { AnalyzeInput } from '../../src/core/model.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { callSite, changedUnit, packageResult } from './results.ts';

type Answer = (planted: PlantedCase) => PackageResult;

const stamp = { date: '2026-12-23', machine: 'test', node: 'v26' };
const options = { now: () => 0, budgetMs: 1000 };

/** Answers as the construction demands. */
const labelled: Answer = ({ expect: wanted }) => {
  const ids = wanted.changed ?? ['index.js#any'];
  const changes = wanted.change === null ? ['body' as const] : [wanted.change];
  return packageResult({
    kind: wanted.kind,
    changed: wanted.kind === 'unchanged' ? [] : ids.map((id) => changedUnit(id, { changes })),
    callSites: wanted.sites.map(({ line, reach }) =>
      callSite(line, { reach, changed: reach === 'none' ? null : 0 }),
    ),
  });
};

describe('scoring planted pairs', () => {
  let cases: readonly PlantedCase[] = [];
  beforeAll(async () => {
    cases = await generateCases();
  }, 30_000);

  const engineOf = (answer: Answer): Pick<Engine, 'analyze'> => {
    const byInput = new Map(cases.map((one) => [one.after, one]));
    return {
      // biome-ignore lint/correctness/useYield: an engine may give its result at once.
      analyze: function* (input: AnalyzeInput) {
        const planted = byInput.get(input.after);
        if (planted === undefined) throw new Error('not a planted case');
        return answer(planted);
      },
    };
  };
  const scoresFor = (answer: Answer) =>
    plantedResults(stamp, outcomesOf(engineOf(answer), cases, options));

  it('gives an engine that is right a full score', () => {
    const { total, failures } = scoresFor(labelled);
    expect(failures).toEqual([]);
    expect(total).toMatchObject({ correct: cases.length, precision: 1, recall: 1 });
  });

  it('catches an engine that always says unchanged', () => {
    const { total } = scoresFor(({ app }) =>
      packageResult({ callSites: app.text.split('\n').map((_, index) => callSite(index + 1)) }),
    );
    const planted = cases.filter((one) => one.expect.kind !== 'unchanged').length;
    expect(total.correct).toBe(cases.length - planted);
    expect(total.recall).toBe(0);
  });

  it('catches an engine that reports a path from every line', () => {
    const loud: Answer = (one) => {
      const result = labelled(one);
      const sites = result.callSites.map((site) => ({ ...site, reach: 'exact' as const }));
      return { ...result, callSites: sites };
    };
    const { total } = scoresFor(loud);
    expect(total.recall).toBe(1);
    expect(total.precision).toBeLessThan(0.9);
    expect(total.correct).toBeLessThan(cases.length);
  });

  it('counts an engine that throws as wrong in that case only', () => {
    const { total, failures } = scoresFor((one) => {
      if (one === cases[0]) throw new Error('too deep');
      return labelled(one);
    });
    expect(failures).toEqual([{ id: cases[0]?.id, why: 'the engine stopped: too deep' }]);
    expect(total.correct).toBe(cases.length - 1);
  });

  it('groups by change and by shape, and every group adds up', () => {
    const { byChange, byShape, total } = scoresFor(labelled);
    const sum = (scores: typeof byChange): number =>
      scores.reduce((count, one) => count + one.cases, 0);
    expect([byChange.length, byShape.length]).toEqual([13, 6]);
    expect([sum(byChange), sum(byShape)]).toEqual([total.cases, total.cases]);
  });

  it('prints the scores, and lists every wrong case with its problems', () => {
    const outcomes = outcomesOf(engineOf(labelled), cases, options);
    const right = plantedResults(stamp, outcomes);
    expect(plantedSummary(right, outcomes)).toContain(
      `planted pairs: ${cases.length} of ${cases.length}`,
    );
    expect(wrongOnes(outcomes)).toEqual([]);
    const silent = outcomesOf(
      engineOf(() => packageResult()),
      cases,
      options,
    );
    const wrong = wrongOnes(silent);
    expect(wrong).toHaveLength(plantedResults(stamp, silent).failures.length);
    expect(wrong.every(({ problems }) => problems.length > 0)).toBe(true);
  });

  it('has a recall of 1 when nothing was planted', () => {
    expect(scoreOf('empty', [])).toMatchObject({ cases: 0, precision: 1, recall: 1 });
  });
});
