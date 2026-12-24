/** One sentence for the image description of a structure. */
import type { CallSite, PackageResult } from '../../src/core/result.ts';
import { isOpenEnded } from '../../src/render/open.ts';
import { clean } from './labels.ts';
import { reasonNote } from './words.ts';

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/** Without files from the reader, every export of the package counts as one use. */
function uses({ callSites }: PackageResult): string {
  const total = callSites.length;
  const exported = total > 0 && callSites.every(({ file }) => file === '');
  return exported
    ? `${total} ${plural(total, 'export', 'exports')}`
    : `${total} ${plural(total, 'call', 'calls')}`;
}
const stand = (count: number): string => plural(count, 'stands', 'stand');

function changedNames(result: PackageResult, indexes: ReadonlySet<number | null>): string {
  const names = result.changed.filter((_, index) => indexes.has(index)).map(({ label }) => label);
  const [first = 'the change', second] = names.map(clean);
  if (names.length < 2) return first;
  return names.length === 2 ? `${first} and ${second}` : `${first} and ${names.length - 1} others`;
}

const count = (result: PackageResult, reach: CallSite['reach']): number =>
  result.callSites.filter((site) => site.reach === reach).length;

function reached(result: PackageResult, reach: 'exact' | 'name', verb: string): string {
  const sites = result.callSites.filter((site) => site.reach === reach);
  const names = changedNames(result, new Set(sites.map(({ changed }) => changed)));
  const total = result.callSites.length;
  const of = total === 1 ? uses(result) : `${sites.length} of ${uses(result)}`;
  return `${of} ${verb} on ${names}, which changed in ${versionOf(result)}`;
}

const versionOf = (result: PackageResult): string => `${clean(result.package)} ${clean(result.to)}`;

function broken(result: PackageResult): string {
  const names = result.surface
    .filter(({ change }) => change === 'removed_export')
    .map(({ name }) => clean(name));
  const [first = 'a name'] = names;
  const others = names.length < 2 ? '' : ` and ${names.length - 1} more`;
  const what = first === 'default' ? `The default export${others}` : `The name ${first}${others}`;
  const verb = plural(names.length, 'is', 'are');
  return `${what} that your code imports ${verb} gone in ${versionOf(result)}, so the file above it falls`;
}

/** No path was found, and it is not known where some calls lead. */
function open(result: PackageResult): string {
  const all = new Set(result.changed.keys());
  const sites = result.callSites.filter((site) => isOpenEnded(result, site)).length;
  if (sites === 0) return calm(result, `we do not know what calls ${changedNames(result, all)}`);
  const total = result.callSites.length;
  const of = total === 1 ? uses(result) : `${sites} of ${uses(result)}`;
  const verb = plural(sites, 'runs', 'run');
  return `${of} ${verb} code in ${versionOf(result)} that we could not follow, so the link is not certain`;
}

/** Everything stands, and `why`. */
function calm(result: PackageResult, why: string): string {
  const total = result.callSites.length;
  const where = versionOf(result);
  if (total === 0) return `We found no call into ${where}`;
  return `${uses(result)} ${stand(total)} on ${where}, and ${why}`;
}

function sentence(result: PackageResult): string {
  switch (result.kind) {
    case 'reaches':
      return reached(result, 'exact', stand(count(result, 'exact')));
    case 'may_reach':
      if (count(result, 'name') === 0) return open(result);
      return `${reached(result, 'name', 'may stand')}, but the link is not certain`;
    case 'no_path':
      return calm(result, 'we found no path to what changed');
    case 'unchanged':
      return calm(result, 'the code under it is the same');
    case 'broken_import':
      return broken(result);
    case 'cannot_read':
      return `${versionOf(result)} is a closed crate: ${reasonNote(result.reason)}`;
  }
}

/** The structure in words. Changed units that no block shows are counted at the end. */
export function sentenceFor(result: PackageResult, hiddenChanges: number): string {
  const more =
    hiddenChanges === 0
      ? ''
      : `, with ${hiddenChanges} more ${plural(hiddenChanges, 'change', 'changes')} not drawn`;
  return `${sentence(result)}${more}.`;
}
