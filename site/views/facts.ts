import type {
  CallSite,
  ChangedUnit,
  PackageResult,
  SurfaceFinding,
} from '../../src/core/result.ts';
import { isOpenEnded } from '../../src/render/open.ts';
import type { Noun, Whose } from '../copy.ts';

/** One result as a page shows it. A shortened link holds fewer call sites than `total`. */
export interface Shown {
  readonly result: PackageResult;
  readonly shortened: boolean;
  readonly total: number;
}

export const whole = (result: PackageResult): Shown => ({
  result,
  shortened: false,
  total: result.callSites.length,
});

/**
 * An import line is no call, unless loading the package reaches a change, or runs code that we
 * could not follow and that no call runs.
 */
export function callsOf(result: PackageResult): readonly CallSite[] {
  const { callSites } = result;
  const calls = callSites.filter((site) => site.use !== 'import' || site.changed !== null);
  if (result.kind !== 'may_reach' || calls.some((site) => isUncertain(result, site))) return calls;
  return callSites.filter((site) => calls.includes(site) || isOpenEnded(result, site));
}

const isUncertain = (result: PackageResult, site: CallSite): boolean =>
  site.changed !== null || isOpenEnded(result, site);

/** The scene draws the calls that the list shows. */
export const onlyCalls = (result: PackageResult): PackageResult => ({
  ...result,
  callSites: callsOf(result),
});

/** Without files from the reader, every export of the package stands in for a call. */
export const isByExport = ({ callSites }: PackageResult): boolean =>
  callSites.length > 0 && callSites.every((site) => site.file === '');

export function whoseCalls({ result, shortened }: Shown): Whose {
  if (isByExport(result)) return 'exports';
  if (shortened) return 'link';
  return callsOf(result).some((site) => site.use === 'import') ? 'sites' : 'yours';
}

const NOUNS: Readonly<Record<ChangedUnit['kind'], Noun>> = {
  function: 'function',
  binding: 'value',
  load: 'place',
};

export function nounOf(units: readonly ChangedUnit[]): Noun {
  const [first] = units;
  const isOne = first !== undefined && units.every((unit) => unit.kind === first.kind);
  return isOne ? NOUNS[first.kind] : 'place';
}

/** `jws 4.0.1` for `jws@4.0.1`. */
export const versioned = (text: string): string => text.replace(/(?<=.)@(?=[^@]*$)/, ' ');

/** Whether pulling the change out shows something that the page does not say before. */
export const canPull = ({ kind }: PackageResult): boolean =>
  kind === 'reaches' || kind === 'may_reach' || kind === 'no_path';

/** Red words are only for calls that stood on a change. */
export const isBadNews = ({ kind }: PackageResult, isDown: boolean): boolean =>
  kind === 'broken_import' || (isDown && kind === 'reaches');

/** Whether the page tells of any call that no path was found from it. No path is no proof. */
export const tellsNoPath = (result: PackageResult): boolean =>
  result.kind === 'no_path' ||
  ((canPull(result) || result.kind === 'broken_import') &&
    callsOf(result).some(({ reach }) => reach === 'none'));

/** Whether a block falls because it stood on a change, and not over an import that is gone. */
export const tellsFall = ({ kind, callSites }: PackageResult): boolean =>
  (kind === 'reaches' || kind === 'broken_import') &&
  callSites.some(({ reach }) => reach === 'exact');

export const removedFrom = ({ surface }: PackageResult): readonly SurfaceFinding[] =>
  surface.filter(({ change }) => change === 'removed_export');

/** The removed name behind a call. One file can use several, so the line and the name decide. */
export function removedAt(
  result: PackageResult,
  { file, line, name, reach }: CallSite,
): SurfaceFinding | undefined {
  if (result.kind !== 'broken_import' || reach !== 'unresolved') return undefined;
  const inFile = removedFrom(result).filter(({ uses }) => uses.some((use) => use.file === file));
  return (
    inFile.find(({ uses }) => uses.some((use) => use.file === file && use.line === line)) ??
    inFile.find((one) => name.split('.').includes(one.name)) ??
    inFile[0]
  );
}
