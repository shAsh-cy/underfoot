import type { Landing, Redirected } from './landing.ts';
import type { CodeGraph, Use } from './model.ts';
import { type Arrivals, pathTo, type Step, type Walk, walkFrom } from './reach.ts';
import type { CallSite, ChangedUnit, Grade, PathStep, Reach } from './result.ts';

/** One use together with everything that can run because of it. */
export interface Site {
  readonly use: Use;
  readonly reach: Reach;
  readonly walk: Walk;
  /** Keys of the changed units reached at the grade of the site, nearest first. */
  readonly reached: readonly string[];
  readonly redirected: Redirected | null;
  /** Keys of the units it can reach that could not be read to the end. */
  readonly unread: ReadonlySet<string>;
}

const NOWHERE: Walk = { exact: new Map(), any: new Map() };

function reachOf(walk: Walk, changed: ReadonlySet<string>): readonly [Reach, readonly string[]] {
  const inOrder = (arrivals: Arrivals): readonly string[] =>
    [...changed].some((key) => arrivals.has(key))
      ? [...arrivals.keys()].filter((key) => changed.has(key))
      : [];
  const exact = inOrder(walk.exact);
  if (exact.length > 0) return ['exact', exact];
  const named = inOrder(walk.any);
  return named.length > 0 ? ['name', named] : ['none', []];
}

const unreadIn = ({ unreadable }: CodeGraph, { any }: Walk): readonly string[] =>
  [...unreadable.keys()].filter((key) => any.has(key));

/**
 * Units that load other code in a way that cannot be read, and run while the module of a use is
 * loaded. Whatever they bring in can be behind each export.
 */
export function unreadAtLoad(loadGraph: CodeGraph, { starts }: Landing): readonly string[] {
  const hidesCode = (key: string): boolean => loadGraph.unreadable.get(key) !== 'computed_call';
  return unreadIn(loadGraph, walkFrom(loadGraph, starts ?? [])).filter(hidesCode);
}

export function toSite(
  graph: CodeGraph,
  { use, starts, redirected }: Landing,
  changed: ReadonlySet<string>,
  atLoad: readonly string[],
): Site {
  const unread = new Set(atLoad);
  if (starts === null) {
    return { use, reach: 'unresolved', walk: NOWHERE, reached: [], redirected, unread };
  }
  const walk = walkFrom(graph, starts);
  for (const key of unreadIn(graph, walk)) unread.add(key);
  const [reach, reached] = reachOf(walk, changed);
  return { use, reach: redirected === null ? reach : 'exact', walk, reached, redirected, unread };
}

const isCallback = (graph: CodeGraph, key: string): boolean =>
  graph.units.get(key)?.label.startsWith('callback in ') ?? false;

/**
 * Leaves out callbacks on the way, which have no name of their own to show. The step after one
 * gets the weaker of the two grades.
 */
function withoutCallbacks(graph: CodeGraph, steps: readonly Step[]): readonly Step[] {
  const shown: Step[] = [];
  let carried: Grade = 'exact';
  steps.forEach(({ key, grade }, index) => {
    const weakest = carried === 'name' ? carried : grade;
    const isHidden = index < steps.length - 1 && isCallback(graph, key);
    if (!isHidden) shown.push({ key, grade: weakest });
    carried = isHidden ? weakest : 'exact';
  });
  return shown;
}

export function toSteps(graph: CodeGraph, walk: Walk, key: string): readonly PathStep[] {
  return withoutCallbacks(graph, pathTo(walk, key)).flatMap(({ key: at, grade }) => {
    const unit = graph.units.get(at);
    if (unit === undefined) return [];
    const { id, label, kind, file, line } = unit;
    return [{ package: unit.package, id, label, kind, file, line, grade }];
  });
}

const redirectedStep = (packageKey: string, one: Redirected): PathStep => ({
  package: packageKey,
  id: one.id,
  label: one.name,
  kind: 'binding',
  file: one.file,
  line: one.afterLine,
  grade: 'exact',
});

export interface Drawing {
  readonly graph: CodeGraph;
  readonly mainPackage: string;
  readonly changed: readonly ChangedUnit[];
  /** The unit that the path of an unchanged call site is drawn to. */
  readonly standsOn: (site: Site) => string | null;
  /** True when the answer is not certain because of code that could not be followed. */
  readonly isOpen: boolean;
}

/** The nearest unit on the way whose calls could not all be followed. */
function goesCold({ walk, unread }: Site): string | null {
  if (unread.size === 0) return null;
  const nearest = (arrivals: Arrivals): string | undefined =>
    [...arrivals.keys()].find((key) => unread.has(key));
  return nearest(walk.exact) ?? nearest(walk.any) ?? null;
}

/** The way to the changed unit that a site shows, or to the place where the trail goes cold. */
function pathOf(site: Site, drawing: Drawing): readonly PathStep[] {
  const { graph, mainPackage, standsOn, isOpen } = drawing;
  if (site.redirected !== null) return [redirectedStep(mainPackage, site.redirected)];
  const target = site.reached[0] ?? (isOpen ? goesCold(site) : null) ?? standsOn(site);
  return target === null ? [] : toSteps(graph, site.walk, target);
}

export function toCallSite(site: Site, drawing: Drawing): CallSite {
  const { use, reach, reached, redirected } = site;
  const path = pathOf(site, drawing);
  const last = path.at(-1);
  const isHit = redirected !== null || reached.length > 0;
  const index = drawing.changed.findIndex(
    (one) => last !== undefined && one.package === last.package && one.id === last.id,
  );
  return {
    file: use.file,
    line: use.line,
    column: use.column,
    name: use.name,
    use: use.use,
    reach,
    changed: isHit && index >= 0 ? index : null,
    reached: reached.length + (redirected === null ? 0 : 1),
    path,
    openEnds: site.unread.size,
  };
}
