import type { CallSite, PackageResult, UnreadableUnit } from '../core/result.ts';

export const NO_PROOF = 'No path found does not mean that none exists.';
export const MISSED = 'How often one is missed is measured';

/** A call without a path to a change, on code whose calls could not all be followed. */
export const isOpenEnded = (
  { kind }: Pick<PackageResult, 'kind'>,
  { reach, openEnds }: CallSite,
): boolean => kind === 'may_reach' && reach === 'none' && openEnds > 0;

/** Units on the way whose calls lead to places that are not known. */
export const unfollowed = ({ read }: PackageResult): readonly UnreadableUnit[] =>
  read.unreadable.filter(({ cause }) => cause !== 'no_caller');

/** Changed units that nothing we can follow leads to. */
export const withoutCaller = ({ read }: PackageResult): readonly UnreadableUnit[] =>
  read.unreadable.filter(({ cause }) => cause === 'no_caller');
