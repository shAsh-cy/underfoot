/** Compares one result of the engine with what was written down before it ran. */
import type { CallSite, ChangeKind, PackageResult, Reach, ResultKind } from '../src/core/result.ts';

export interface ExpectedCall {
  readonly line: number;
  readonly reach: Reach;
  /** Id of the unit at the end of the path. Null when nothing is reached or nothing is known. */
  readonly changed: string | null;
}

export interface Expectation {
  readonly kind: ResultKind;
  readonly callSites: readonly ExpectedCall[];
  /** Null when the list cannot be known. */
  readonly changed: readonly string[] | null;
}

/** Details that only some cases demand. */
export interface Details {
  readonly change?: ChangeKind | null;
  readonly reason?: string;
}

export interface Comparison {
  /** Readable differences. The case is correct when there are none. */
  readonly problems: readonly string[];
  /** True when every difference is only another spelling of the same unit. */
  readonly namingOnly: boolean;
  /** Changed units and reaching lines that were expected and found. */
  readonly found: number;
  readonly missed: number;
  readonly invented: number;
}

interface Tally {
  readonly problems: string[];
  readonly naming: string[];
  found: number;
  missed: number;
  invented: number;
}

const MOST_LISTED = 5;
const FILLER = /^(?:get|set|static|prototype|exports|module|default|\d+)$/;

/** The file and the plain identifiers of an id, without the marks that engines may add. */
export function looseId(id: string): string {
  const cut = id.indexOf('#');
  const words = id.slice(cut + 1).split(/[^\w$]+/);
  const kept = words.filter((word) => word !== '' && !FILLER.test(word));
  return `${id.slice(0, cut)}#${kept.join('.')}`;
}

/** Notes another spelling of an expected id. Returns false when the ids name different units. */
function sameUnit(expected: string, actual: string, tally: Tally): boolean {
  if (expected === actual) return true;
  if (looseId(expected) !== looseId(actual)) return false;
  tally.naming.push(`naming only: expected ${expected}, got ${actual}`);
  return true;
}

const STRENGTH: Readonly<Record<Reach, number>> = { exact: 3, name: 2, unresolved: 1, none: 0 };
const reaches = (reach: Reach): boolean => reach === 'exact' || reach === 'name';

function strongest(sites: readonly CallSite[]): CallSite | null {
  return sites.reduce<CallSite | null>(
    (best, one) => (best === null || STRENGTH[one.reach] > STRENGTH[best.reach] ? one : best),
    null,
  );
}

function compareUnits(expected: readonly string[], actual: readonly string[], tally: Tally): void {
  const left = [...actual];
  for (const id of expected) {
    const exact = left.indexOf(id);
    const index = exact === -1 ? left.findIndex((one) => sameUnit(id, one, tally)) : exact;
    if (index === -1) {
      tally.missed += 1;
      tally.problems.push(`missed: ${id} is not in the list of changed units`);
    } else {
      tally.found += 1;
      left.splice(index, 1);
    }
  }
  tally.invented += left.length;
  for (const id of left.slice(0, MOST_LISTED)) {
    tally.problems.push(`invented: ${id} is in the list of changed units`);
  }
  const more = left.length - MOST_LISTED;
  if (more > 0) tally.problems.push(`invented: ${more} more units are in the list`);
}

function compareReach(expected: ExpectedCall, actual: Reach, tally: Tally): void {
  if (reaches(expected.reach) && reaches(actual)) tally.found += 1;
  else if (reaches(expected.reach)) tally.missed += 1;
  else if (reaches(actual)) tally.invented += 1;
  if (expected.reach !== actual) {
    tally.problems.push(`line ${expected.line}: expected ${expected.reach}, got ${actual}`);
  }
}

function compareCall(expected: ExpectedCall, result: PackageResult, tally: Tally): void {
  const site = strongest(result.callSites.filter((one) => one.line === expected.line));
  if (site === null) {
    if (reaches(expected.reach)) tally.missed += 1;
    tally.problems.push(`line ${expected.line}: no call site is reported`);
    return;
  }
  compareReach(expected, site.reach, tally);
  const end = site.changed === null ? null : (result.changed[site.changed]?.id ?? null);
  if (expected.changed === null || !reaches(site.reach)) return;
  if (end !== null && sameUnit(expected.changed, end, tally)) return;
  tally.problems.push(`line ${expected.line}: expected a path to ${expected.changed}, got ${end}`);
}

function compareDetails(details: Details, result: PackageResult, tally: Tally): void {
  const { change, reason } = details;
  const kinds = new Set(result.changed.flatMap((one) => one.changes));
  if (change !== undefined && change !== null && !kinds.has(change)) {
    tally.problems.push(`expected a change of kind ${change}, got ${[...kinds].join(', ')}`);
  }
  if (reason !== undefined && result.reason !== reason) {
    tally.problems.push(`expected the reason ${reason}, got ${result.reason}`);
  }
}

/**
 * These results stand above any list, and the list says nothing about them. When the package
 * cannot be read there is none, and beside a broken import it is not asserted.
 */
const WITHOUT_LISTS = new Set<ResultKind>(['broken_import', 'cannot_read']);

export function compare(
  expected: Expectation,
  result: PackageResult,
  details: Details = {},
): Comparison {
  const tally: Tally = { problems: [], naming: [], found: 0, missed: 0, invented: 0 };
  if (expected.kind !== result.kind) {
    tally.problems.push(`expected ${expected.kind}, got ${result.kind}`);
  }
  for (const call of expected.callSites) compareCall(call, result, tally);
  if (!WITHOUT_LISTS.has(expected.kind)) {
    const known = new Set(expected.callSites.map((one) => one.line));
    const extra = result.callSites.filter((one) => !known.has(one.line) && reaches(one.reach));
    tally.invented += extra.length;
    tally.problems.push(...extra.map((one) => `invented: line ${one.line} reaches a change`));
    const units = result.changed.map((one) => one.id);
    if (expected.changed !== null) compareUnits(expected.changed, units, tally);
  }
  compareDetails(details, result, tally);
  const { problems, naming, found, missed, invented } = tally;
  return {
    problems: [...problems, ...new Set(naming)],
    namingOnly: problems.length === 0 && naming.length > 0,
    found,
    missed,
    invented,
  };
}
