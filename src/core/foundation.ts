import type { CodeGraph } from './model.ts';
import { pathTo, reachingTo, type Walk } from './reach.ts';
import type { PathStep } from './result.ts';
import { type Site, toSteps } from './sites.ts';

/** Paths to unchanged code are drawn at most this long. */
const MOST_STEPS = 4;
const MOST_SHARED = 2;

/** Unchanged code that several call sites stand on. */
interface Foundation {
  readonly steps: readonly PathStep[];
  readonly standsOn: (site: Site) => string | null;
}

/** Named code that is worth showing. Statements and callbacks say nothing to a reader. */
function isShown(graph: CodeGraph, key: string): boolean {
  const unit = graph.units.get(key);
  if (unit === undefined || unit.kind === 'load') return false;
  return !unit.label.startsWith('callback in ');
}

const isInside = ({ exact }: Walk, key: string): boolean =>
  exact.has(key) && exact.get(key)?.from !== null;

/** Counts the call sites that stand on each unit which leads to no changed code. */
function countShared(
  graph: CodeGraph,
  sites: readonly Site[],
  changed: ReadonlySet<string>,
): ReadonlyMap<string, number> {
  const reaching = reachingTo(graph, changed);
  const counts = new Map<string, number>();
  for (const { walk } of sites) {
    for (const key of walk.exact.keys()) {
      if (reaching.has(key) || !isShown(graph, key)) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
}

export function foundationOf(
  graph: CodeGraph,
  sites: readonly Site[],
  changed: ReadonlySet<string>,
): Foundation {
  const counts = countShared(graph, sites, changed);
  const countOf = (key: string): number => counts.get(key) ?? 0;
  const byCount = (left: string, right: string): number =>
    countOf(right) - countOf(left) || (left < right ? -1 : 1);
  const isNear = ({ walk }: Site, key: string): boolean => {
    const { length } = pathTo(walk, key);
    return length > 1 && length <= MOST_STEPS;
  };
  const shared = [...counts.keys()]
    .filter((key) => countOf(key) > 1)
    .filter((key) => sites.some((site) => isInside(site.walk, key) && isNear(site, key)))
    .sort(byCount)
    .slice(0, MOST_SHARED);
  const standsOn = (site: Site): string | null => {
    const common = shared.find((key) => site.walk.exact.has(key) && isNear(site, key));
    if (common !== undefined) return common;
    const near = [...site.walk.exact.keys()].filter((key) => isShown(graph, key));
    return near.find((key) => isNear(site, key)) ?? near[0] ?? null;
  };
  const steps = shared.flatMap((key) => {
    const site = sites.find(({ walk }) => walk.exact.has(key));
    const last = site === undefined ? undefined : toSteps(graph, site.walk, key).at(-1);
    return last === undefined ? [] : [{ ...last, grade: 'exact' as const }];
  });
  return { steps, standsOn };
}
