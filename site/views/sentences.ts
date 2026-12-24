/** What the page says about a result, before and after the change is pulled out. */
import type { CallSite, CannotReadReason, PackageResult } from '../../src/core/result.ts';
import { isOpenEnded, unfollowed, withoutCaller } from '../../src/render/open.ts';
import { DETAIL, LIMIT, PATHS, RESULT, SCENE, STOOD } from '../copy.ts';
import {
  callsOf,
  canPull,
  nounOf,
  type Shown,
  tellsNoPath,
  versioned,
  whoseCalls,
} from './facts.ts';
import { listed, named, plainName } from './node.ts';

const REASONS: Readonly<Record<CannotReadReason, string>> = {
  minified: RESULT.minified,
  native: RESULT.native,
  wasm: RESULT.wasm,
  over_limit: RESULT.overLimit,
  out_of_time: RESULT.outOfTime,
  no_entry: RESULT.noEntry,
  not_parsed: RESULT.notParsed,
  not_available: RESULT.notAvailable,
};

export interface Said {
  readonly sentence: string;
  /** Names are between backticks. */
  readonly detail: string;
  /** What the answer can miss: a path to a change, or the change itself. */
  readonly caveat?: 'path' | 'change';
}

const reaching = (result: PackageResult, reach: CallSite['reach']): readonly CallSite[] =>
  callsOf(result).filter((site) => site.reach === reach);

/** `glob.ts:12`, or the name of an export. The list has the whole path of the file. */
export function placeOf(site: CallSite): string {
  if (site.file === '') return site.name;
  return PATHS.line(site.file.replace(/^.*\//, ''), site.line);
}

const places = (sites: readonly CallSite[]): string =>
  listed([...new Set(sites.map((site) => named(placeOf(site))))]);

const whereOf = ({ package: name, to }: PackageResult): string => plainName(`${name} ${to}`);

/** The names that changed and the package that holds them, which can be a dependency. */
function changedWhere(result: PackageResult): readonly [names: string, where: string] {
  const { changed } = result;
  const holders = new Set(changed.map((unit) => unit.package));
  const [holder] = holders;
  const names = listed([...new Set(changed.map((unit) => named(unit.label)))]);
  const isOne = holders.size === 1 && holder !== undefined;
  return [names, isOne ? plainName(versioned(holder)) : whereOf(result)];
}

/** Says what was not followed. An answer without it would claim too much. */
export function limitsOf(result: PackageResult): readonly string[] {
  const { read, dependencies } = result;
  const open = unfollowed(result).length;
  const left = dependencies.filter((one) => !one.followed && one.toRange !== null);
  const names = listed(left.map((one) => named(one.name)));
  return [
    ...(open > 0 ? [LIMIT.unreadable(open)] : []),
    ...(read.unparsed.length > 0 ? [LIMIT.unparsed(read.unparsed.length)] : []),
    ...(left.length > 0 ? [LIMIT.dependency(names, left.length)] : []),
  ];
}

function gone(result: PackageResult): string {
  const names = result.surface.filter((one) => one.change === 'removed_export');
  const where = whereOf(result);
  if (names.length === 0) return DETAIL.notChecked(where);
  if (names.every((one) => one.name === 'default')) return DETAIL.goneDefault(where);
  return DETAIL.gone(listed(names.map((one) => named(one.name))), where);
}

/** The names of the changes that these calls end at. */
const changesAt = (result: PackageResult, sites: readonly CallSite[]): string =>
  listed([...new Set(sites.map((site) => named(result.changed[site.changed ?? -1]?.label ?? '')))]);

/**
 * How many of the changes these calls stand on. A call names only one of those that it reaches, so
 * for several calls the number can be a lower limit.
 */
function stoodOn({ changed }: PackageResult, hit: readonly CallSite[]): string {
  if (changed.length === 1) return STOOD.it;
  const most = Math.max(...hit.map(({ reached }) => reached));
  const known = Math.max(most, new Set(hit.map((site) => site.changed)).size);
  if (known >= changed.length) return STOOD.all;
  return hit.length === 1 || most === 1 ? STOOD.some(known) : STOOD.least(known);
}

/** With more calls than this, the answer gives their number and leaves the names to the list. */
const MOST_NAMED = 3;
const isShort = ({ length }: readonly CallSite[]): boolean => length > 0 && length <= MOST_NAMED;

/** Every call is in the answer: what reaches the change, what may, and what does not. */
function reaches(shown: Shown): Said {
  const { result } = shown;
  const [hit, may] = [reaching(result, 'exact'), reaching(result, 'name')];
  const [rest, lost] = [reaching(result, 'none'), reaching(result, 'unresolved')];
  const total = callsOf(result).length;
  const stood = RESULT.reaches(hit.length, total, whoseCalls(shown), stoodOn(result, hit));
  const more = may.length === 0 ? '' : ` ${RESULT.alsoMay(may.length, result.changed.length)}`;
  const quiet = isShort(rest) ? places(rest) : DETAIL.others(rest.length);
  return {
    sentence: `${stood}${more}`,
    detail: [
      DETAIL.reaches(places(hit), changesAt(result, hit)),
      ...(isShort(may) ? [DETAIL.alsoMay(places(may), changesAt(result, may))] : []),
      ...(rest.length === 0 ? [] : [DETAIL.stands(quiet)]),
      ...(lost.length === 0 ? [] : [DETAIL.unresolved(places(lost))]),
    ].join(' '),
  };
}

/** No path was found, and something on the way keeps us from saying more. */
function openEnd(shown: Shown): Said {
  const { result } = shown;
  const [names, where] = changedWhere(result);
  const sites = callsOf(result).filter((site) => isOpenEnded(result, site));
  if (sites.length === 0 && withoutCaller(result).length === 0 && result.read.unparsed.length > 0) {
    return {
      sentence: RESULT.notRead(result.read.unparsed.length),
      detail: DETAIL.notRead(names, where),
    };
  }
  if (sites.length === 0) {
    const lonely = listed(withoutCaller(result).map(({ label }) => named(label)));
    return {
      sentence: RESULT.noCaller(result.changed.length),
      detail: DETAIL.noCaller(lonely === '' ? names : lonely, where),
    };
  }
  return {
    sentence: RESULT.openEnd(sites.length, whoseCalls(shown)),
    detail: openEndsOf(sites, names),
  };
}

function openEndsOf(sites: readonly CallSite[], changed: string): string {
  const ends = new Set(sites.flatMap(({ path }) => path.at(-1)?.label ?? []));
  return DETAIL.openEnd(places(sites), listed([...ends].map(named)), changed);
}

function mayReach(shown: Shown): Said {
  const { result } = shown;
  const sites = reaching(result, 'name');
  if (sites.length === 0) return openEnd(shown);
  const open = callsOf(result).filter((site) => isOpenEnded(result, site));
  const byName = DETAIL.mayReach(places(sites), changesAt(result, sites));
  const [names] = changedWhere(result);
  return {
    sentence: RESULT.mayReach(sites.length + open.length, whoseCalls(shown)),
    detail: open.length === 0 ? byName : `${byName} ${openEndsOf(open, names)}`,
  };
}

function standing(result: PackageResult, sentence: string, detail: string): Said {
  const [limit] = limitsOf(result);
  return { sentence, detail: limit ?? detail };
}

/** The whole answer, with what it can miss. A page shows it after the pull. */
export function answerOf(shown: Shown): Said {
  const said = wordsFor(shown);
  if (shown.result.kind === 'unchanged') return { ...said, caveat: 'change' };
  return tellsNoPath(shown.result) ? { ...said, caveat: 'path' } : said;
}

const sameFor = (shown: Shown): string =>
  whoseCalls(shown) === 'exports' ? RESULT.unchangedExports : RESULT.unchanged;

function wordsFor(shown: Shown): Said {
  const { result } = shown;
  switch (result.kind) {
    case 'reaches':
      return reaches(shown);
    case 'may_reach':
      return mayReach(shown);
    case 'no_path':
      return standing(
        result,
        RESULT.noPath(result.changed.length, whoseCalls(shown)),
        DETAIL.noPath(...changedWhere(result)),
      );
    case 'unchanged':
      return standing(
        result,
        sameFor(shown),
        DETAIL.unchanged(result.read.functions, whereOf(result)),
      );
    case 'broken_import':
      return { sentence: RESULT.brokenImport, detail: gone(result) };
    case 'cannot_read':
      return {
        sentence: REASONS[result.reason ?? 'not_parsed'],
        detail:
          result.reason === 'minified' && result.detail !== null
            ? DETAIL.file(named(result.detail))
            : DETAIL.notChecked(whereOf(result)),
      };
  }
}

/** Says that the picture leaves something out. A crate stands for all calls, so it does not. */
export function leftOut(shown: Shown, hidden: number): string {
  const total = callsOf(shown.result).length;
  const isPart = hidden > 0 && hidden < total;
  return isPart ? SCENE.room(total - hidden, total, whoseCalls(shown)) : '';
}

/** What stands before the pull. A result without a red block is told at once. */
export function openingOf(shown: Shown): Said {
  const { result } = shown;
  if (!canPull(result)) return answerOf(shown);
  const { changed } = result;
  const [names, where] = changedWhere(result);
  return {
    sentence: RESULT.before(changed.length, nounOf(changed)),
    detail: DETAIL.before(names, where, changed.length > 1),
  };
}
