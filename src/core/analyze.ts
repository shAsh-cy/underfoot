import { type Check, OutOfTime, startClock } from './clock.ts';
import { findUses } from './consumer.ts';
import { entriesNamed } from './folders.ts';
import { foundationOf } from './foundation.ts';
import { entriesOf, toGraph, toLoadGraph } from './graph.ts';
import { type Entered, isOpen, unitsWithoutCaller } from './guard.ts';
import { hiddenChanges } from './hidden.ts';
import { importUses } from './imports.ts';
import { joinLandings, type Landing, landingOf, type OpenedPair } from './landing.ts';
import { linkProgram } from './link.ts';
import { type Entry, type FileCache, loadProgram, type Program, packageKey } from './load.ts';
import type { EntryPair } from './match.ts';
import type {
  Analyze,
  AnalyzeInput,
  CodeGraph,
  Consumer,
  PackageFiles,
  Progress,
  Use,
  UseScan,
} from './model.ts';
import { newPowers, newScripts } from './powers.ts';
import { openEntry } from './readable.ts';
import { exportedNames, exportNamesWith } from './resolve.ts';
import type {
  CannotReadReason,
  ChangedUnit,
  PackageResult,
  ResultKind,
  SurfaceFinding,
} from './result.ts';
import { addTables, type Review, reviewPrograms } from './review.ts';
import { type Site, toCallSite, toSite, unreadAtLoad } from './sites.ts';
import { changedUnits, emptyResult, kindOf, readSummary, unreadResult } from './summary.ts';
import { compareSurface } from './surface.ts';

/** Both versions of the packages, read as far as the entries reach. */
interface Loaded {
  readonly before: Program;
  readonly after: Program;
  readonly pairs: ReadonlyMap<string, OpenedPair>;
}

interface Reading {
  readonly check: Check;
  /** Files to read although nothing loads them by a name that is known. */
  readonly hidden: readonly string[];
}

const entryKey = ({ specifier, mode }: Entry): string => `${mode} ${specifier}`;

const byName = (left: PackageFiles, right: PackageFiles): number =>
  left.name < right.name ? -1 : 1;

function load(
  input: AnalyzeInput,
  entries: readonly Entry[],
  cache: FileCache,
  { check, hidden }: Reading,
): Loaded {
  const { before, after, dependencies } = input;
  const others = [...dependencies];
  const old = [before, ...others.map((one) => one.before).sort(byName)];
  const now = [after, ...others.map((one) => one.after).sort(byName)];
  const programs = [
    loadProgram(old, entries, cache, check, hidden),
    loadProgram(now, entries, cache, check, hidden),
  ] as const;
  const pairs = new Map<string, OpenedPair>();
  for (const entry of entries) {
    const { specifier, mode } = entry;
    pairs.set(entryKey(entry), [
      openEntry(programs[0], before, specifier, mode),
      openEntry(programs[1], after, specifier, mode),
    ]);
  }
  return { before: programs[0], after: programs[1], pairs };
}

/** One use for each name that the old version exports. New names are not in use yet. */
function usesOfExports(
  input: AnalyzeInput,
  mode: Extract<Consumer, { kind: 'exports' }>['mode'],
  { before, pairs }: Loaded,
  check: Check,
): readonly Use[] {
  const specifier = input.after.name;
  const opened = pairs.get(entryKey({ specifier, mode }))?.[0];
  if (opened?.status !== 'open') return [];
  const { names, isComplete } = exportedNames(linkProgram(before, check).world, opened.file, mode);
  const base = { file: '', line: 0, column: 0, use: 'call', specifier, mode } as const;
  // What has no name that can be read is still an export, so the module stands for it.
  const { esm, assigned } = opened.file.model.frame.module;
  const isWhole = mode === 'require' && (assigned.length > 0 || (!esm && !isComplete));
  const whole = isWhole
    ? [{ ...base, name: 'module.exports', members: [], memberOnValue: null }]
    : [];
  return [
    ...whole,
    ...[...names].sort().map((name) => ({ ...base, name, members: [name], memberOnValue: null })),
  ];
}

interface Started {
  readonly loaded: Loaded;
  readonly scan: UseScan;
}

function start(input: AnalyzeInput, cache: FileCache, reading: Reading): Started {
  const { consumer } = input;
  if (consumer.kind === 'files') {
    const scan = findUses(consumer, input.after.name);
    const written = entriesOf([...scan.uses, ...(scan.looks ?? [])]);
    const named = written.flatMap((entry) => entriesNamed(input, entry));
    const entries = new Map(named.map((entry) => [entryKey(entry), entry]));
    return { scan, loaded: load(input, [...entries.values()], cache, reading) };
  }
  const { mode } = consumer;
  const loaded = load(input, [{ specifier: input.after.name, mode }], cache, reading);
  const uses = usesOfExports(input, mode, loaded, reading.check);
  return { loaded, scan: { uses, typeUses: [], unparsed: [] } };
}

/** The reason why no import can be followed, or null when at least one can. */
function whyClosed(
  pairs: ReadonlyMap<string, OpenedPair>,
): { readonly reason: CannotReadReason; readonly detail: string | null } | null {
  const closed = [...pairs.values()].map(([before, after]) => {
    if (after.status === 'closed') return after;
    return before.status === 'closed' ? before : null;
  });
  return closed.includes(null) ? null : (closed[0] ?? null);
}

const entryPairs = (pairs: ReadonlyMap<string, OpenedPair>): readonly EntryPair[] =>
  [...pairs.values()].flatMap(([before, after]) =>
    before.status === 'open' && after.status === 'open' ? [[before.file, after.file]] : [],
  );

function findSurface(
  input: AnalyzeInput,
  scan: UseScan,
  cache: FileCache,
): readonly SurfaceFinding[] {
  const { before, after } = input;
  return compareSurface({ before, after, scan, exportNames: exportNamesWith(cache) });
}

/** Walks from every use. An import only runs what a module runs while it is loaded. */
function walkAll(
  landings: readonly Landing[],
  graph: CodeGraph,
  loadGraph: CodeGraph,
  changed: ReadonlySet<string>,
  check: Check,
): readonly Site[] {
  const isImport = ({ use }: Landing): boolean => use.use === 'import';
  const imports = landings.filter(isImport);
  const atLoad = new Map(
    imports.map((one) => [entryKey(one.use), unreadAtLoad(loadGraph, one)] as const),
  );
  return landings.map((landing) => {
    check();
    const unread = atLoad.get(entryKey(landing.use)) ?? [];
    return toSite(isImport(landing) ? loadGraph : graph, landing, changed, unread);
  });
}

/** An import only counts as a call site of its own when running the module matters. */
const countedSites = (all: readonly Site[], written: number): readonly Site[] =>
  all.filter(({ reached }, index) => index < written || reached.length > 0 || written === 0);

interface Found {
  readonly changed: readonly ChangedUnit[];
  readonly graph: CodeGraph;
  readonly keys: ReadonlySet<string>;
  readonly pairs: ReadonlyMap<string, OpenedPair>;
}

/**
 * What can be said about the whole comparison. `no_path` needs a graph without open ends, and one
 * that knows what runs the changed code.
 */
function verdictOf(
  { consumer }: AnalyzeInput,
  review: Review,
  sites: readonly Site[],
  { changed, graph, keys, pairs }: Found,
): { readonly kind: ResultKind; readonly uncalled: readonly string[] } {
  const kind = kindOf(sites, changed);
  if (kind !== 'no_path') return { kind, uncalled: [] };
  if (isOpen(sites, review.after.world.program, graph, keys)) {
    // Without a user, each export says by itself how many of its ways are open.
    return { kind: consumer.kind === 'files' ? 'may_reach' : kind, uncalled: [] };
  }
  const entered = [...pairs].flatMap(([key, [, after]]): readonly Entered[] => {
    const [mode, specifier = ''] = key.split(' ');
    if (after.status !== 'open') return [];
    return [{ file: after.file, specifier, mode: mode === 'import' ? 'import' : 'require' }];
  });
  const uncalled = unitsWithoutCaller(review.after, graph, entered, keys);
  return { kind: uncalled.length > 0 ? 'may_reach' : kind, uncalled };
}

/** What each use enters. A name with an unknown part can mean several modules. */
function landAll(
  input: AnalyzeInput,
  review: Review,
  { pairs }: Loaded,
  scan: UseScan,
): readonly Landing[] {
  const all = [...scan.uses, ...importUses(input, scan.uses), ...(scan.looks ?? [])];
  const isBroad = input.consumer.kind === 'exports';
  return all.map((use) => {
    const named = entriesNamed(input, use).flatMap((one) => {
      const pair = pairs.get(entryKey(one));
      return pair === undefined ? [] : [landingOf(review, use, pair, isBroad)];
    });
    return joinLandings(use, named);
  });
}

function* compare(input: AnalyzeInput, reading: Reading): Generator<Progress, PackageResult, void> {
  const { check } = reading;
  const cache: FileCache = new Map();
  const { loaded, scan } = start(input, cache, reading);
  const { pairs, before, after } = loaded;
  const surface = findSurface(input, scan, cache);
  const isBroken = surface.some(({ change }) => change === 'removed_export');
  const closed = whyClosed(pairs);
  if (closed !== null && !isBroken) {
    return { ...unreadResult(input, closed.reason, closed.detail), surface };
  }
  const review = reviewPrograms(before, after, entryPairs(pairs), check);
  const { homes } = review.after;
  const functions = [...homes.keys()].filter(({ kind }) => kind === 'function').length;
  yield { stage: 'read', files: after.files.size, functions };
  const landings = landAll(input, review, loaded, scan);
  addTables(review);
  const mainKey = packageKey(input.after);
  const changed = changedUnits(review, landings, mainKey);
  yield { stage: 'compared', changed: changed.length };
  const graph = toGraph(review.after, input.after);
  const keys = new Set(review.differences.keys());
  const walked = walkAll(landings, graph, toLoadGraph(review.after, graph), keys, check);
  const sites = countedSites(walked, scan.uses.length);
  const foundation = foundationOf(graph, sites, keys);
  const verdict = verdictOf(input, review, sites, { changed, graph, keys, pairs });
  const isOpen = !isBroken && verdict.kind === 'may_reach';
  const drawing = { graph, mainPackage: mainKey, changed, standsOn: foundation.standsOn, isOpen };
  const reached = sites.filter((site) => site.reach === 'exact' || site.reach === 'name').length;
  yield { stage: 'walked', callSites: sites.length, reached };
  const read = readSummary(review.after, graph, sites, verdict.uncalled);
  const isSame = verdict.kind === 'unchanged' && !isBroken && reading.hidden.length === 0;
  const hidden = isSame ? hiddenChanges(input, after, read) : [];
  if (hidden.length > 0) return yield* compare(input, { check, hidden });
  return {
    ...emptyResult(input),
    kind: isBroken ? 'broken_import' : verdict.kind,
    changed,
    callSites: sites.map((site) => toCallSite(site, drawing)),
    foundation: foundation.steps,
    surface,
    powers: [...newScripts(input), ...newPowers(review.sides.before, review.after, check)],
    read,
  };
}

/** How engines say that a call stack or a list is too large. Firefox has a name of its own. */
const isTooDeep = (error: unknown): boolean =>
  error instanceof RangeError || (error instanceof Error && error.name === 'InternalError');

export const analyze: Analyze = function* (input, options) {
  try {
    return yield* compare(input, { check: startClock(options), hidden: [] });
  } catch (error) {
    if (error instanceof OutOfTime) return unreadResult(input, 'out_of_time', null);
    // Thousands of files that pass a name on to each other are no mistake in this tool.
    if (isTooDeep(error)) return unreadResult(input, 'not_parsed', null);
    throw error;
  }
};
