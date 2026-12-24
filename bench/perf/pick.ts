import type { PackageFiles } from '../../src/core/model.ts';
import { isReadable } from '../baseline/crude.ts';
import { mainFile, usualMode } from '../baseline/entry.ts';
import type { PinnedPair } from '../t4/pairs.ts';

const SCRIPT = /\.[cm]?js$/;

export const scriptCharacters = ({ files }: PackageFiles): number =>
  [...files].reduce((sum, [path, text]) => (SCRIPT.test(path) ? sum + text.length : sum), 0);

/** True when the package has a main entry that is a script and not minified. */
export function hasReadableEntry(pack: PackageFiles): boolean {
  const entry = mainFile(pack, usualMode(pack));
  return entry !== null && isReadable(entry);
}

/** The first pair of each package. The list has the newest pair of a package first. */
export const newestPairs = (pairs: readonly PinnedPair[]): readonly PinnedPair[] =>
  pairs.filter((pair, index) => pairs.findIndex((one) => one.package === pair.package) === index);

interface Sized {
  readonly pair: PinnedPair;
  readonly size: number;
}

/** Shares of the sorted list. The fifth is the median, the last stands for large packages. */
const CUTS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95];

export function acrossSizes(sized: readonly Sized[]): readonly Sized[] {
  const sorted = [...sized].sort((one, two) => one.size - two.size);
  return CUTS.flatMap((cut) => {
    const one = sorted[Math.round(cut * (sorted.length - 1))];
    return one === undefined ? [] : [one];
  });
}
