import type {
  CallSite,
  CannotReadReason,
  DependencyChange,
  PackageResult,
  ResultKind,
} from '../core/result.ts';
import { bareLabel, changedThings } from './changes.ts';
import type { ResultSentence } from './contract.ts';
import { isOpenEnded, unfollowed, withoutCaller } from './open.ts';
import { code, counted, listed, type Phrase, plural, prose, toPlain } from './phrase.ts';

/** Strongest first. This is also the order of packages in a report. */
export const STRENGTH: readonly ResultKind[] = [
  'broken_import',
  'reaches',
  'may_reach',
  'cannot_read',
  'no_path',
  'unchanged',
];

/** Without a repository, the exports of the package stand in for call sites. */
export const isByExport = ({ callSites }: Pick<PackageResult, 'callSites'>): boolean =>
  callSites.length > 0 && callSites.every((site) => site.file === '');

/** An import line is no call site, unless loading the package reaches a change. */
export const callSitesOf = ({ callSites }: PackageResult): readonly CallSite[] =>
  callSites.filter((site) => site.use !== 'import' || site.changed !== null);

const isMoved = ({ fromVersion, toVersion, fromRange, toRange }: DependencyChange): boolean =>
  fromVersion !== toVersion || fromRange !== toRange;

/** What keeps a result from being the whole answer. */
function gapsOf(result: PackageResult): readonly Phrase[] {
  const { dependencies, read } = result;
  const gaps: Phrase[] = [];
  const left = dependencies.filter((one) => !one.followed && isMoved(one) && one.toRange !== null);
  if (left.length > 0) {
    const names = listed(left.map((one) => [code(one.name)]));
    gaps.push([...names, ` also changed and ${plural(left.length, 'was', 'were')} not compared`]);
  }
  const open = unfollowed(result).length;
  if (open > 0) {
    const reached = isByExport(result) ? 'that can be reached' : 'your code can reach';
    const verb = plural(open, 'makes', 'make');
    gaps.push([`${counted(open, 'function')} ${reached} ${verb} calls we could not follow`]);
  }
  const lonely = withoutCaller(result);
  if (lonely.length > 0) {
    const names = listed(lonely.map(({ label }) => [code(bareLabel(label))]));
    gaps.push(['we found nothing that calls ', ...names]);
  }
  const broken = read.unparsed.length;
  if (broken > 0) gaps.push([`${counted(broken, 'file')} could not be parsed`]);
  /** After a name is gone, the calls through it lead nowhere, and the report says so already. */
  const lost = result.kind === 'broken_import' ? 0 : countAt(result, 'unresolved');
  if (lost > 0) {
    const sites = counted(lost, isByExport(result) ? 'export' : 'call site');
    gaps.push([`${sites} could not be matched to code in the package`]);
  }
  return gaps;
}

/** Empty when everything was followed. */
export function gapPhrase(result: PackageResult): Phrase {
  const gaps = gapsOf(result);
  return gaps.length === 0 ? [] : ['This check is incomplete: ', ...listed(gaps, 4), '.'];
}

const REASONS: Readonly<Record<CannotReadReason, (detail: Phrase | null) => Phrase>> = {
  minified: (detail) => [...(detail ?? ['Its code']), ' is minified'],
  native: (detail) => ['It runs native code', ...(detail === null ? [] : [', ', ...detail])],
  wasm: (detail) => ['It runs WebAssembly', ...(detail === null ? [] : [', ', ...detail])],
  over_limit: (detail) => ['It is over a size limit', ...inBrackets(asProse(detail))],
  out_of_time: () => ['It took too long to read'],
  no_entry: (detail) => ['We did not find the file that your import loads', ...inBrackets(detail)],
  not_parsed: (detail) => [...(detail ?? ['A file']), ' could not be parsed'],
  not_available: (detail) => ['The download failed', ...inBrackets(asProse(detail))],
};

/** These details are sentences of our own that can hold a name. */
const asProse = (detail: Phrase | null): Phrase | null =>
  detail?.map((part) => (typeof part === 'string' ? part : prose(part.text))) ?? null;

const inBrackets = (detail: Phrase | null): Phrase =>
  detail === null ? [] : [' (', ...detail, ')'];

function reasonPhrase({ reason, detail }: PackageResult): Phrase {
  const text = detail === null ? null : [code(detail)];
  const why = reason === null ? ['The reason is not known'] : REASONS[reason](text);
  return ['We could not read this package. ', ...why, ', so this upgrade was not checked.'];
}

/** `2 of your 5 call sites reach`. */
export function reachWords(reached: number, total: number, byExport: boolean): string {
  const noun = byExport ? 'export' : 'call site';
  const verb = plural(reached, 'reaches', 'reach');
  if (total === 1) return byExport ? `The only export ${verb}` : `Your only call site ${verb}`;
  return `${reached} of ${byExport ? '' : 'your '}${total} ${noun}s ${verb}`;
}

const countAt = (result: PackageResult, reach: CallSite['reach']): number =>
  callSitesOf(result).filter((site) => site.reach === reach).length;

/** Numbers behind the first sentence, for one result or for a whole report. */
export interface Totals {
  readonly byExport: boolean;
  readonly gone: number;
  readonly exact: number;
  readonly name: number;
  /** Call sites on code that could not be followed to its end. */
  readonly open: number;
  readonly sites: number;
  readonly changed: PackageResult['changed'];
}

export function totalsOf(results: readonly PackageResult[]): Totals {
  const sum = (count: (one: PackageResult) => number): number =>
    results.reduce((all, one) => all + count(one), 0);
  return {
    byExport: results.some(isByExport),
    gone: sum(({ surface }) => surface.filter((one) => one.change === 'removed_export').length),
    exact: sum((one) => countAt(one, 'exact')),
    name: sum((one) => countAt(one, 'name')),
    open: sum((one) => callSitesOf(one).filter((site) => isOpenEnded(one, site)).length),
    sites: sum((one) => callSitesOf(one).length),
    changed: results.flatMap((one) => one.changed),
  };
}

export function goneSentence({ gone }: Totals): string {
  const names = gone > 1 ? `${gone} names that are` : 'a name that is';
  return `You import ${names} gone in the new version.`;
}

export const reachSentence = ({ exact, sites, byExport }: Totals): string =>
  `${reachWords(exact, sites, byExport)} code that changed.`;

/** No path is certain. What makes a path possible differs: a name, an open end, or no caller. */
export function mayReachSentence({ name, open, changed, byExport }: Totals): string {
  const noun = byExport ? 'export' : 'call site';
  if (name > 0) return `No certain path. ${counted(name, noun)} may reach code that changed.`;
  if (open === 0) {
    return `No path found, but we do not know what calls ${changedThings(changed)} that changed.`;
  }
  const verb = plural(open, 'runs', 'run');
  return `No certain path. ${counted(open, noun)} ${verb} code that we could not follow to its end, and that may reach what changed.`;
}

export const noPathSentence = ({ changed, byExport }: Totals): string =>
  `No path found from ${byExport ? 'any export' : 'your code'} to ${changedThings(changed)} that changed.`;

/** The paragraph that opens a package, with what limits it. */
export function sentencePhrase(result: PackageResult): Phrase {
  const totals = totalsOf([result]);
  const gap = gapPhrase(result);
  const limited = (text: string): Phrase => (gap.length === 0 ? [text] : [`${text} `, ...gap]);
  switch (result.kind) {
    case 'broken_import':
      return [goneSentence(totals)];
    case 'reaches':
      return [reachSentence(totals)];
    case 'may_reach':
      return [mayReachSentence(totals)];
    case 'cannot_read':
      return reasonPhrase(result);
    case 'no_path':
      return limited(noPathSentence(totals));
    default:
      return limited('The code you load is the same in both versions.');
  }
}

export const resultSentence: ResultSentence = (result) => toPlain(sentencePhrase(result));
