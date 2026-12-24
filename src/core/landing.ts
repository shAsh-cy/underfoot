import { enterAll, enterUse, isExported, meaningOfUse, readingOf } from './enter.ts';
import { toEdges } from './graph.ts';
import type { LoadedFile } from './load.ts';
import { lostMember } from './lost.ts';
import type { Edge, Use } from './model.ts';
import type { FileUnit } from './program.ts';
import type { Opened } from './readable.ts';
import type { ChangeKind, Grade } from './result.ts';
import type { Review } from './review.ts';
import { isUnresolved } from './targets.ts';
import { isLookingUse, isOpenUse } from './ways.ts';

/** An export that leads to other code than before, although no body differs. */
export interface Redirected {
  readonly file: string;
  readonly id: string;
  readonly name: string;
  readonly change: ChangeKind;
  readonly beforeLine: number;
  readonly afterLine: number;
}

/** What one use enters in the new version, and whether that is other code than before. */
export interface Landing {
  readonly use: Use;
  /** Null when the used name does not exist. */
  readonly starts: readonly Edge[] | null;
  readonly redirected: Redirected | null;
}

/** The entry file of an import in both versions. */
export type OpenedPair = readonly [before: Opened, after: Opened];

/** The line that gives a member of a module its value. */
function lineOfExport({ model }: LoadedFile, name: string | undefined): number {
  const { named, assigned } = model.frame.module;
  const written = model.writes.find(({ key }) => key === name)?.value;
  const node = named.get(name ?? 'default')?.node ?? written ?? assigned[0];
  return node?.loc.start.line ?? 1;
}

function redirect(
  { sides, sameness }: Review,
  use: Use,
  before: LoadedFile,
  after: LoadedFile,
  isBroad: boolean,
): Redirected | null {
  const old = meaningOfUse(sides.before.world, before, use);
  const now = meaningOfUse(sides.after.world, after, use);
  const reading = readingOf(use, isBroad);
  const lost =
    reading === 'known' && !isOpenUse(use)
      ? null
      : lostMember(
          { world: sides.before.world, values: old.values },
          { world: sides.after.world, values: now.values },
          reading === 'open',
        );
  const change = sameness.targetChange(old.targets, now.targets, true) ?? lost?.change ?? null;
  if (change === null) return null;
  const last = use.memberOnValue ?? lost?.name ?? null;
  const names = [...use.members, ...(last === null ? [] : [last])];
  const { path } = after.model;
  return {
    file: path,
    id: `${path}#${['exports', ...names].join('.')}`,
    name: names.at(-1) ?? 'exports',
    change,
    beforeLine: lineOfExport(before, use.members[0]),
    afterLine: lineOfExport(after, use.members[0]),
  };
}

export function landingOf(
  review: Review,
  use: Use,
  [before, after]: OpenedPair,
  isBroad: boolean,
): Landing {
  const isMissing = { use, starts: null, redirected: null };
  if (before.status === 'closed' || after.status === 'closed') return isMissing;
  const { after: connected, sides } = review;
  const enter = (units: ReadonlyMap<FileUnit, Grade>): readonly Edge[] => toEdges(connected, units);
  if (use.use === 'import') {
    const load = new Map([[after.file.model.frame.load, 'exact' as const]]);
    return { use, starts: enter(load), redirected: null };
  }
  // Code often asks for a member that a package does not have, which says nothing about others.
  if (isLookingUse(use)) {
    return { use, starts: enter(enterUse(connected, after.file, use, isBroad)), redirected: null };
  }
  // A method that no known class has can still be found by its name.
  const isExport = use.memberOnValue === null;
  if (isExport && isUnresolved(meaningOfUse(sides.after.world, after.file, use).targets)) {
    const wasThere = !isUnresolved(meaningOfUse(sides.before.world, before.file, use).targets);
    if (!wasThere && !after.file.model.esm) {
      // The name is in neither version, so the way in which it is exported was not understood.
      return { use, starts: enter(enterAll(connected, after.file)), redirected: null };
    }
    if (!isExported(sides.after.world, after.file, use)) return isMissing;
  }
  return {
    use,
    starts: enter(enterUse(connected, after.file, use, isBroad)),
    redirected: redirect(review, use, before.file, after.file, isBroad),
  };
}

/** One landing for a use whose name can mean several modules. */
export function joinLandings(use: Use, landings: readonly Landing[]): Landing {
  const [first, second] = landings;
  if (first !== undefined && second === undefined) return first;
  const known = landings.flatMap(({ starts }) => (starts === null ? [] : [starts]));
  return {
    use,
    starts: known.length === 0 ? null : known.flat(),
    redirected: landings.find(({ redirected }) => redirected !== null)?.redirected ?? null,
  };
}
