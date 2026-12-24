import type { CallSite, PackageResult, PathStep, Reach } from '../core/result.ts';
import { bareLabel, changePhrase, packageOf, placeText } from './changes.ts';
import { isOpenEnded } from './open.ts';
import { code, counted, listed, type Phrase } from './phrase.ts';
import { callSitesOf } from './sentence.ts';

/** Call sites that take the same way to the same change. */
export interface Row {
  readonly places: Phrase;
  /** Call sites in this row. */
  readonly count: number;
  readonly path: string;
  readonly change: Phrase;
  /** Whether a step of the path is a guess by name. */
  readonly byName: boolean;
}

/** Longest name of one step, and most steps that are written out. */
const MOST_IN_STEP = 60;
const MOST_STEPS = 5;

const short = (text: string): string =>
  text.length <= MOST_IN_STEP ? text : `${text.slice(0, MOST_IN_STEP - 3)}...`;

/** The function that a module exports has no name of its own. */
const NAMELESS = new Set(['exports', 'default']);

/** `parse`, or `createSign in jws` where the path enters another package. */
function stepText(step: PathStep, before: string): string {
  const owner = packageOf(step.package);
  const label = short(bareLabel(step.label));
  return owner === before ? label : `${label} in ${short(owner)}`;
}

/** What the code writes, then the units on the way: `picomatch.isMatch > picomatch > parse`. */
export function pathText(result: PackageResult, site: CallSite): string {
  const written = site.use === 'import' ? `import ${short(site.name)}` : short(site.name);
  const steps = site.path.map((step, index) => {
    const previous = site.path[index - 1];
    return stepText(step, previous === undefined ? result.package : packageOf(previous.package));
  });
  const [entry = ''] = steps;
  const repeats = NAMELESS.has(entry) || written === entry || written.endsWith(`.${entry}`);
  const names = [written, ...(repeats ? steps.slice(1) : steps)].filter(
    (name, index, all) => name !== all[index - 1],
  );
  if (names.length <= MOST_STEPS) return names.join(' > ');
  const hidden = names.length - MOST_STEPS + 1;
  return [...names.slice(0, 2), `(${hidden} more)`, ...names.slice(-2)].join(' > ');
}

/** What stands at the end of the path: a change, or code whose calls are not known. */
function changeAt(result: PackageResult, site: CallSite): Phrase | null {
  if (isOpenEnded(result, site)) return ['not known, because we could not follow its calls'];
  const unit = result.changed[site.changed ?? -1];
  if (unit === undefined) return null;
  const rest = site.reached - 1;
  return [
    ...changePhrase(result, unit),
    ...(rest > 0 ? [` and ${counted(rest, 'more change')}`] : []),
  ];
}

function rowOf(result: PackageResult, sites: readonly CallSite[], path: string): Row | null {
  const [first] = sites;
  if (first === undefined) return null;
  const change = changeAt(result, first);
  if (change === null) return null;
  return {
    /** Two calls in one line are one place to look at. */
    places: listed([...new Set(sites.map(placeText))].map((place) => [code(place)])),
    count: sites.length,
    path,
    change,
    byName: first.reach === 'name',
  };
}

const RANK: Readonly<Record<Reach, number>> = { exact: 0, name: 1, none: 2, unresolved: 2 };

/** Certain paths first. The order inside is the order of the result. */
export function rowsOf(result: PackageResult): readonly Row[] {
  const reaching = callSitesOf(result)
    .filter((site) => site.changed !== null || isOpenEnded(result, site))
    .sort((one, other) => RANK[one.reach] - RANK[other.reach]);
  const groups = Map.groupBy(reaching, (site) =>
    JSON.stringify([site.reach, site.changed, site.reached, pathText(result, site)]),
  );
  return [...groups.values()].flatMap((sites) => {
    const [first] = sites;
    const row = first === undefined ? null : rowOf(result, sites, pathText(result, first));
    return row === null ? [] : [row];
  });
}
