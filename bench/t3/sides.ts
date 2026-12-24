import type { Manifests, NpmManifest } from '../install.ts';
import { type ReleaseCase, type Side, versionsOf } from './cases.ts';

export interface BehaviourRun {
  /** Workspace that holds this side of the case. */
  readonly folder: string;
  readonly script: string;
  readonly recorded: string;
}

const SIDES: readonly Side[] = ['before', 'after'];
const folderOf = (one: ReleaseCase, side: Side): string => `cases/${one.id}/${side}`;

const withScript = (cases: readonly ReleaseCase[]): readonly ReleaseCase[] =>
  cases.filter((one) => one.behaviour !== null);

/** One workspace for each side of each case, so that one lockfile pins everything. */
export function manifestsFor(cases: readonly ReleaseCase[]): Manifests {
  const sides = withScript(cases).flatMap((one) =>
    SIDES.map((side): readonly [string, NpmManifest] => [
      `${folderOf(one, side)}/package.json`,
      {
        name: `case-${one.id}-${side}`,
        private: true,
        dependencies: Object.fromEntries(versionsOf(one, side)),
      },
    ]),
  );
  const root: NpmManifest = { name: 'real-releases', private: true, workspaces: ['cases/*/*'] };
  return new Map([['package.json', root], ...sides]);
}

export function runsOf(cases: readonly ReleaseCase[]): readonly BehaviourRun[] {
  return cases.flatMap((one) => {
    const { behaviour } = one;
    if (behaviour === null) return [];
    return SIDES.map((side) => ({
      folder: folderOf(one, side),
      script: behaviour.script,
      recorded: behaviour[side],
    }));
  });
}
