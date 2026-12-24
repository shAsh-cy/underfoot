/** One plain sentence for each measurement, or that it was not made yet. */
import { COMMON } from '../copy.ts';
import { TRUST } from '../copy-pages.ts';
import { h, type Tag } from '../views/node.ts';
import type { Measured } from './content.ts';

const sum = (values: readonly number[]): number => values.reduce((total, one) => total + one, 0);

interface Told {
  readonly text: string;
  /** What the evidence page lists. A wrong answer is not always a path that was missed. */
  readonly listed: (count: number) => string;
  readonly count: number;
}

function planted({ planted: results }: Measured): Told | null {
  if (results === null) return null;
  const { correct, cases } = results.total;
  return { text: TRUST.plantedText(correct, cases), listed: TRUST.wrong, count: cases - correct };
}

function reality({ reality: results }: Measured): Told | null {
  if (results === null) return null;
  const { packages } = results;
  const hit = sum(packages.map((row) => row.hit));
  const executed = sum(packages.map((row) => row.executed));
  return {
    text: TRUST.realityText(hit, executed, packages.length),
    listed: TRUST.misses,
    count: sum(packages.map((row) => row.misses.length)),
  };
}

function releases({ releases: results }: Measured): Told | null {
  if (results === null) return null;
  const { correct, cases } = results;
  const pairs = new Set(cases.map((one) => `${one.package} ${one.from} ${one.to}`));
  return {
    text: TRUST.releasesText(correct, cases.length, pairs.size),
    listed: TRUST.wrong,
    count: cases.length - correct,
  };
}

function told(title: string, id: string, one: Told | null): readonly Tag[] {
  if (one === null) return [h('dt', {}, title), h('dd', {}, COMMON.notMeasured)];
  const wrong =
    one.count === 0 ? TRUST.allRight : h('a', { href: `evidence/#${id}` }, one.listed(one.count));
  return [h('dt', {}, title), h('dd', {}, one.text, ' ', wrong)];
}

export function measuredViews(measured: Measured): readonly Tag[] {
  const { yields } = measured;
  const quiet =
    yields === null
      ? COMMON.notMeasured
      : TRUST.yieldsText(yields.quiet, yields.exports, yields.pairs.length);
  return [
    ...told(TRUST.planted, 'planted', planted(measured)),
    ...told(TRUST.reality, 'reality', reality(measured)),
    ...told(TRUST.releases, 'releases', releases(measured)),
    h('dt', {}, TRUST.yields),
    h('dd', {}, quiet),
  ];
}
