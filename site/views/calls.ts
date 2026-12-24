/** Call sites as text. The list says the same as the picture, in words. */
import type { CallSite, PackageResult, PathStep } from '../../src/core/result.ts';
import { isOpenEnded } from '../../src/render/open.ts';
import { PATHS, SCENE } from '../copy.ts';
import { callsOf, removedAt } from './facts.ts';
import { h, named, rich, type Tag, type View, visible } from './node.ts';

const packageOf = (text: string): string => text.replace(/(?<=.)@[^@]*$/, '');

/** The function that a module exports has no name of its own. */
const NAMELESS = /^(?:exports|default)(?:\(\))?$/;
const MOST_STEPS = 6;

function stepName(step: PathStep, before: string): string {
  const owner = packageOf(step.package);
  return owner === before ? step.label : `${step.label} in ${owner}`;
}

/** What the code writes, then the names on the way down. Repeats and empty names are left out. */
export function pathNames(result: PackageResult, site: CallSite): readonly string[] {
  const written = site.use === 'import' ? PATHS.imports(site.name) : site.name;
  const steps = site.path.map((step, index) => {
    const previous = site.path[index - 1];
    return stepName(step, previous === undefined ? result.package : packageOf(previous.package));
  });
  const [entry = ''] = steps;
  const bare = entry.replace(/\(\)$/, '');
  const repeats = NAMELESS.test(entry) || written === bare || written.endsWith(`.${bare}`);
  const names = [written, ...(repeats ? steps.slice(1) : steps)];
  return names.filter((name, index) => name !== names[index - 1]).map(visible);
}

/** A long middle is counted, as in the picture. */
export function shortWay(names: readonly string[]): readonly string[] {
  if (names.length <= MOST_STEPS) return names;
  const hidden = names.length - MOST_STEPS + 1;
  return [...names.slice(0, 2), SCENE.steps(hidden), ...names.slice(3 - MOST_STEPS)];
}

export const fullPlace = (site: CallSite): string =>
  visible(site.file === '' ? site.name : PATHS.line(site.file, site.line));

/** `stands on parse()`, or that nothing was found. */
export function standsOn(result: PackageResult, site: CallSite): string {
  const label = result.changed[site.changed ?? -1]?.label;
  if (label !== undefined) {
    const more = site.reached > 1 ? ` ${SCENE.more(site.reached - 1)}` : '';
    const verb = site.reach === 'name' ? PATHS.mayReach : PATHS.reaches;
    return `${verb} ${named(label)}${more}`;
  }
  if (isOpenEnded(result, site)) return PATHS.openEnd;
  if (removedAt(result, site) !== undefined) return PATHS.gone(visible(result.to));
  if (site.reach === 'unresolved') return PATHS.unresolved;
  return result.kind === 'unchanged' ? PATHS.same : PATHS.none;
}

export function wayView(result: PackageResult, site: CallSite): Tag {
  const names = shortWay(pathNames(result, site));
  return h('p', { class: 'way' }, names.join(' > '));
}

/** Strongest first, so that a long list starts with what needs a look. */
const RANK: Readonly<Record<CallSite['reach'], number>> = {
  exact: 0,
  name: 1,
  unresolved: 2,
  none: 3,
};

export const inReadingOrder = (result: PackageResult): readonly CallSite[] =>
  callsOf(result).toSorted((one, other) => RANK[one.reach] - RANK[other.reach]);

const hitClass = (site: CallSite): string => (site.changed === null ? 'call' : 'call hit');

export function siteView(result: PackageResult, site: CallSite): readonly View[] {
  return [
    h('code', { class: 'place' }, fullPlace(site)),
    ' ',
    h('span', { class: 'stands' }, ...rich(standsOn(result, site))),
  ];
}

/** Enough to see the kinds of calls. An empty code box can give hundreds of exports. */
const MOST_CALLS = 10;

/** The list on the start page. A long one starts with the strongest calls and keeps the rest closed. */
export function callList(result: PackageResult): Tag {
  const items = inReadingOrder(result).map((site) =>
    h(
      'li',
      { class: hitClass(site) },
      h('p', { class: 'site' }, ...siteView(result, site)),
      wayView(result, site),
    ),
  );
  const list = (some: readonly Tag[]): Tag => h('ul', { class: 'calls' }, ...some);
  if (items.length <= MOST_CALLS + 1) return list(items);
  const rest = items.slice(MOST_CALLS);
  return h(
    'div',
    {},
    list(items.slice(0, MOST_CALLS)),
    h('details', { class: 'others' }, h('summary', {}, PATHS.more(rest.length)), list(rest)),
  );
}
