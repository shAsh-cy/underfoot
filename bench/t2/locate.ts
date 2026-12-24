import type { PackageFiles } from '../../src/core/model.ts';
import type { Executed } from './coverage.ts';
import { type Lockfile, placeOf } from './lockfile.ts';
import type { Ran } from './reality.ts';

/** Puts every function that ran into the package that was read for its install folder. */
export function locate(
  executed: readonly Executed[],
  lock: Lockfile,
  byPlace: ReadonlyMap<string, PackageFiles | undefined>,
): readonly Ran[] {
  return executed.map(({ file, ...rest }) => {
    const at = placeOf(lock, file);
    const pack = at === null ? undefined : byPlace.get(at.place);
    if (at === null || pack === undefined) return { ...rest, pack: null, path: file };
    return { ...rest, pack, path: at.path };
  });
}

/** npm installs one version in several folders. The graph knows a version once. */
export const distinct = (packages: readonly PackageFiles[]): readonly PackageFiles[] => [
  ...new Map(packages.map((pack) => [`${pack.name}@${pack.version}`, pack])).values(),
];
