import type { PackageResult, Report, SkippedBump } from '../core/result.ts';
import { LIMITS } from '../product.ts';
import { changePhrase } from './changes.ts';
import { closingPhrase, detailLines, goneLines, headingPhrase } from './details.ts';
import { code, counted, listed, named, type Phrase, plural, prose } from './phrase.ts';
import { type Row, rowsOf } from './rows.ts';
import {
  gapPhrase,
  goneSentence,
  isByExport,
  mayReachSentence,
  noPathSentence,
  reachSentence,
  STRENGTH,
  sentencePhrase,
  type Totals,
  totalsOf,
} from './sentence.ts';

/** A changed unit, and the exports whose path ends there. */
interface Change {
  readonly change: Phrase;
  readonly reachedBy: Phrase;
}

/** One part of a report, before it is written as Markdown or for a terminal. */
export type Block =
  | { readonly block: 'title' | 'text' | 'closing'; readonly phrase: Phrase }
  | { readonly block: 'lines'; readonly lines: readonly Phrase[] }
  | { readonly block: 'package'; readonly name: Phrase; readonly versions: Phrase }
  | { readonly block: 'rows'; readonly rows: readonly Row[] }
  | { readonly block: 'changes'; readonly changes: readonly Change[] }
  /** Lines that stay closed until a reader opens them. */
  | { readonly block: 'closed'; readonly title: string; readonly lines: readonly Phrase[] }
  /** Says that finding no path is no proof, with a link to how often one is missed. */
  | { readonly block: 'proof' }
  | { readonly block: 'link'; readonly text: string; readonly result: PackageResult };

/** Most packages with a section of their own, and most lines in a closed list. */
const MOST_SECTIONS = 20;
const MOST_IN_LIST = 40;

const rankOf = (result: PackageResult): number => STRENGTH.indexOf(result.kind);
const isQuiet = ({ kind }: PackageResult): boolean => kind === 'no_path' || kind === 'unchanged';

const text = (phrase: Phrase): Block => ({ block: 'text', phrase });
const textIf = (phrase: Phrase): readonly Block[] => (phrase.length === 0 ? [] : [text(phrase)]);

const linesIf = (lines: readonly Phrase[]): readonly Block[] =>
  lines.length === 0 ? [] : [{ block: 'lines', lines }];

const BY_NAME =
  '(by name): one step matched only by the name of a method, so the call may go somewhere else.';

function rowBlocks(result: PackageResult, most: number): readonly Block[] {
  const rows = rowsOf(result);
  if (rows.length === 0) return [];
  const shown = rows.slice(0, most);
  const left = rows.slice(most).reduce((all, row) => all + row.count, 0);
  const table: readonly Block[] = shown.length === 0 ? [] : [{ block: 'rows', rows: shown }];
  const guess = shown.some((row) => row.byName) ? [text([BY_NAME])] : [];
  const more = shown.length === 0 ? 'call site' : 'more call site';
  const rest = left === 0 ? [] : [text([`${counted(left, more)} not shown here.`])];
  return [...table, ...rest, ...guess];
}

/** What changed, when there are no rows that say it. */
function changeBlocks(result: PackageResult, most: number): readonly Block[] {
  const { changed, callSites } = result;
  if (changed.length === 0) return [];
  const changes = changed.slice(0, most).map((unit, index) => {
    const names = callSites
      .filter((site) => site.changed === index)
      .sort((one, other) => Number(one.reach === 'name') - Number(other.reach === 'name'))
      .map((site) => [code(site.name), ...(site.reach === 'name' ? [' (by name)'] : [])]);
    return { change: changePhrase(result, unit), reachedBy: listed(names, 6) };
  });
  const rest = changed.length - changes.length;
  const several = isByExport(result) && callSites.some((site) => site.reached > 1);
  const guess = callSites.some((site) => site.reach === 'name');
  return [
    { block: 'changes', changes },
    ...(rest > 0 ? [text([`${counted(rest, 'more change')} not shown here.`])] : []),
    ...(several
      ? [text(['An export that reaches several changes is listed at one of them.'])]
      : []),
    ...(guess ? [text([BY_NAME])] : []),
  ];
}

function linkBlock(result: PackageResult): readonly Block[] {
  if (result.changed.length === 0) return [];
  const text = rowsOf(result).length > 0 ? 'See the path' : 'See what changed';
  return [{ block: 'link', text, result }];
}

interface Section {
  readonly result: PackageResult;
  readonly rows: number;
  readonly changes: number;
  /** The title already says what this package's sentence says. */
  readonly isOnly: boolean;
}

/** Rows with a path, and what changed where the rows do not say it. */
function pathBlocks(result: PackageResult, rows: number, changes: number): readonly Block[] {
  if (rowsOf(result).length === 0 || isByExport(result)) return changeBlocks(result, changes);
  /** Rows that end in code we could not follow do not say what changed. */
  const { exact, name } = totalsOf([result]);
  const isOpen = exact + name === 0;
  return [...rowBlocks(result, rows), ...(isOpen ? changeBlocks(result, changes) : [])];
}

/** Everything about one package under its heading. */
function sectionBlocks({ result, rows, changes, isOnly }: Section): readonly Block[] {
  const [name, versions] = headingPhrase(result);
  const totals = totalsOf([result]);
  const also = result.kind === 'broken_import' && totals.exact > 0 ? [reachSentence(totals)] : [];
  const gap = isQuiet(result) || result.kind === 'cannot_read' ? [] : gapPhrase(result);
  return [
    { block: 'package', name, versions },
    ...(isOnly ? [] : [text(sentencePhrase(result))]),
    ...linesIf(goneLines(result)),
    ...textIf(also),
    ...pathBlocks(result, rows, changes),
    ...linesIf(detailLines(result)),
    ...textIf(gap),
    ...linkBlock(result),
  ];
}

/** Rows for each package: one for everybody, and what is left for the first ones. */
function shareRows(results: readonly PackageResult[]): readonly number[] {
  const wanted = results.map((result) => rowsOf(result).length);
  let left = LIMITS.commentRows - wanted.filter((count) => count > 0).length;
  return wanted.map((count, index) => {
    if (count === 0 || index >= LIMITS.commentRows) return 0;
    const extra = Math.min(count - 1, Math.max(0, left));
    left -= extra;
    return 1 + extra;
  });
}

function sections(
  results: readonly PackageResult[],
  changes: number,
  isOnly: boolean,
): readonly Block[] {
  const rows = shareRows(results);
  const shown = results.slice(0, MOST_SECTIONS);
  const rest = results.slice(MOST_SECTIONS).map((one) => [named(one.package)]);
  return [
    ...shown.flatMap((result, index) =>
      sectionBlocks({ result, rows: rows[index] ?? 0, changes, isOnly }),
    ),
    ...(rest.length === 0 ? [] : [text(['Also with findings: ', ...listed(rest, 20), '.'])]),
  ];
}

function closedList(title: string, lines: readonly Phrase[]): readonly Block[] {
  if (lines.length === 0) return [];
  const rest = lines.length - MOST_IN_LIST;
  const more: Phrase[] = rest > 0 ? [[`${rest} more`]] : [];
  return [{ block: 'closed', title, lines: [...lines.slice(0, MOST_IN_LIST), ...more] }];
}

function quietLine(result: PackageResult): Phrase {
  const [name, versions] = headingPhrase(result);
  return [...name, ' ', ...versions, ': ', ...sentencePhrase(result)];
}

const quietTitle = (count: number): string =>
  `${counted(count, 'package')} where we found no path from your code to a change`;

/** Packages that were not compared, with one line for each reason. */
function skippedLines(skipped: readonly SkippedBump[]): readonly Phrase[] {
  return [...Map.groupBy(skipped, (one) => one.why)].map(([why, group]) => {
    const names = group.map(({ name }) => [code(name)]);
    return [...listed(names, 10), ': ', prose(why)];
  });
}

/** The first line for several packages. The strongest result decides what it says. */
function manySentence(results: readonly PackageResult[]): Phrase {
  const totals: Totals = totalsOf(results);
  const unread = results.filter(({ kind }) => kind === 'cannot_read').length;
  const gap = results.some((one) => isQuiet(one) && gapPhrase(one).length > 0)
    ? ' Not everything could be followed, see below.'
    : '';
  switch (results[0]?.kind) {
    case 'broken_import':
      return [goneSentence(totals)];
    case 'reaches':
      return [reachSentence(totals)];
    case 'may_reach':
      return [mayReachSentence(totals)];
    case 'cannot_read':
      return unread === results.length
        ? [`We could not read any of the ${unread} packages.`]
        : [`We could not read ${unread} of the ${results.length} packages.${gap}`];
    case 'no_path':
      return [`${noPathSentence(totals)}${gap}`];
    default:
      return [
        `The code you load is the same in both versions of all ${results.length} packages.${gap}`,
      ];
  }
}

function withoutResults(skipped: readonly SkippedBump[]): readonly Block[] {
  const count = skipped.length;
  if (count === 0) {
    return [{ block: 'title', phrase: ['No package that your code uses changed.'] }];
  }
  const verb = plural(count, 'was', 'were');
  const title = `${counted(count, 'package')} changed and ${verb} not compared.`;
  return [
    { block: 'title', phrase: [title] },
    { block: 'lines', lines: skippedLines(skipped) },
  ];
}

/** A call in a file that nobody read is missing from every answer, so the report names the file. */
const unreadList = (files: readonly string[]): readonly Block[] =>
  closedList(
    `${counted(files.length, 'file')} of yours not read, too large or closed`,
    files.map((file) => [code(file)]),
  );

/** The parts of a report in reading order: the answer, the evidence, then what was not checked. */
export function documentOf(
  { results, skipped, unread = [] }: Report,
  mostChanges: number,
): readonly Block[] {
  if (results.length === 0) return [...withoutResults(skipped), ...unreadList(unread)];
  const sorted = results.toSorted((one, other) => rankOf(one) - rankOf(other));
  const [first] = sorted;
  const isOnly = sorted.length === 1;
  const loud = isOnly ? sorted : sorted.filter((one) => !isQuiet(one));
  const quiet = isOnly ? [] : sorted.filter(isQuiet);
  const title = isOnly && first !== undefined ? sentencePhrase(first) : manySentence(sorted);
  return [
    { block: 'title', phrase: title },
    ...sections(loud, mostChanges, isOnly),
    ...closedList(quietTitle(quiet.length), quiet.map(quietLine)),
    ...closedList(`${counted(skipped.length, 'package')} not compared`, skippedLines(skipped)),
    ...unreadList(unread),
    ...(sorted.some(({ kind }) => kind === 'no_path') ? [{ block: 'proof' } as const] : []),
    { block: 'closing', phrase: closingPhrase(results) },
  ];
}
