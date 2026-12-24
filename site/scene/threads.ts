/** One thread per place in the user's code: the pieces it stands on, from the bottom up. */
import type { CallSite, ChangedUnit, PackageResult, PathStep } from '../../src/core/result.ts';
import { isOpenEnded } from '../../src/render/open.ts';
import { removedAt, removedFrom } from '../views/facts.ts';
import type { BlockKind } from './contract.ts';
import { clean, fileLabel } from './labels.ts';
import { reasonNote, WORDS } from './words.ts';

/** What happens to the user's code on this thread when the change is pulled out. */
export type Fate = 'falls' | 'leans' | 'stays';

export interface Piece {
  /** Pieces with the same id that stand on the same piece are one block. */
  readonly id: string;
  readonly kind: BlockKind;
  readonly name: string;
  readonly title: string;
  readonly note: string | null;
  readonly rows: number;
  readonly loose: boolean;
  readonly leans: boolean;
}

export interface Thread {
  readonly sites: readonly number[];
  readonly fate: Fate;
  /** What the thread ends on. Threads with the same foot belong to one tower. */
  readonly foot: string;
  /** From the foot up, without the file. */
  readonly pieces: readonly Piece[];
  readonly file: Piece;
}

const PLAIN: Omit<Piece, 'id' | 'kind' | 'name' | 'title'> = {
  note: null,
  rows: 1,
  loose: false,
  leans: false,
};

const packageName = (id: string): string => id.slice(0, Math.max(id.lastIndexOf('@'), 1));

export const unitKey = (unit: { readonly package: string; readonly id: string }): string =>
  `${unit.package}/${unit.id}`;

const titleOf = (step: PathStep): string =>
  `${clean(step.label)} in ${clean(step.file)}, line ${step.line}, ${clean(step.package)}`;

/** Labels that a parser gives to code without a name of its own. */
const NAMELESS = /^(?:exports|module\.exports|default|anonymous)?(?:\(\))?$/;

const isNameless = (step: PathStep): boolean => NAMELESS.test(step.label);

function importName(step: PathStep, site: CallSite): string {
  if (!isNameless(step)) return clean(step.label);
  return site.use === 'call' ? `${clean(site.name)}()` : clean(site.name);
}

const FATES: Readonly<Record<CallSite['reach'], Fate>> = {
  exact: 'falls',
  name: 'leans',
  none: 'stays',
  unresolved: 'stays',
};

/** A call on code that could not be followed leans, although no path was found. */
const fateOf = (result: PackageResult, site: CallSite): Fate =>
  isOpenEnded(result, site) ? 'leans' : FATES[site.reach];

/**
 * Everything above this step is uncertain. It is the lowest one that only a name leads to. Below
 * a call that could not be followed it is the change itself, so all of its steps lean.
 */
const uncertainFrom = (site: CallSite): number =>
  site.reach === 'none'
    ? site.path.length
    : site.path.findLastIndex((step) => step.grade === 'name');

export function changedPiece(unit: ChangedUnit, main: string): Piece {
  const owner = ownerOf(unit);
  return {
    ...PLAIN,
    id: unitKey(unit),
    kind: 'changed',
    name: clean(unit.label),
    title: `${clean(unit.label)} in ${clean(unit.after.file)}, line ${unit.after.line}, changed`,
    note: owner === main ? WORDS.changed : WORDS.changedIn(clean(owner)),
    loose: true,
  };
}

function stepPiece(result: PackageResult, site: CallSite, index: number, step: PathStep): Piece {
  const fate = fateOf(result, site);
  const owner = packageName(step.package);
  const isOpen = isOpenEnded(result, site) && index === site.path.length - 1;
  const inOther = owner === result.package ? null : WORDS.inPackage(clean(owner));
  const name = index === 0 ? importName(step, site) : clean(step.label);
  return {
    ...PLAIN,
    id: `${fate}/${unitKey(step)}/${index === 0 ? name : ''}`,
    kind: index === 0 ? 'import' : 'inside',
    name,
    title: titleOf(step),
    note: isOpen ? WORDS.notFollowed : inOther,
    loose: fate !== 'stays',
    leans: fate === 'leans' && index < uncertainFrom(site),
  };
}

interface Spot {
  readonly file: string;
  readonly line: number;
  readonly name: string;
}

/** Without files from the reader, an export stands where a file would. */
function filePiece({ file, line, name }: Spot, fate: Fate, more: number): Piece {
  const isExport = file === '';
  return {
    ...PLAIN,
    id: isExport ? `export/${name}` : `file/${file}:${line}`,
    kind: 'file',
    name: isExport ? clean(name) : fileLabel(file, line),
    title: isExport ? `${clean(name)}, ${WORDS.anExport}` : `${clean(file)}, line ${line}`,
    note: more === 0 ? null : WORDS.more(more),
    loose: fate !== 'stays',
    leans: fate === 'leans',
  };
}

const unresolvedPiece = (site: CallSite): Piece => ({
  ...PLAIN,
  id: `unresolved/${site.name}`,
  kind: 'import',
  name: clean(site.name),
  title: `${clean(site.name)}, ${WORDS.notResolved}`,
  note: WORDS.notResolved,
});

/** Several towers share the base, so none of them draws it as its own foot. */
function aboveBase(site: CallSite, steps: readonly Piece[], base: string | null): readonly Piece[] {
  const end = site.path.at(-1);
  const onBase = end !== undefined && unitKey(end) === base && steps.length > 1;
  return onBase ? steps.slice(1) : steps;
}

const ownerOf = (unit: ChangedUnit): string => packageName(unit.package);

/**
 * Changes that the only red block stands for beside its own. A call names one of the places that it
 * reaches, so with more than one red block nobody knows which of the others belongs to which.
 */
export function sharedChanges(result: PackageResult): number {
  const { callSites, changed } = result;
  const [index, ...others] = new Set(callSites.flatMap((site) => site.changed ?? []));
  const unit = changed[index ?? -1];
  if (unit === undefined || others.length > 0) return 0;
  if (callSites.some((site) => isOpenEnded(result, site))) return 0;
  const most = Math.max(...callSites.map(({ reached }) => reached));
  return Math.min(most, changed.length) - 1;
}

function changeUnder(result: PackageResult, index: number): readonly Piece[] {
  const unit = result.changed[index];
  if (unit === undefined) return [];
  const piece = changedPiece(unit, result.package);
  const others = sharedChanges(result);
  if (others === 0) return [piece];
  const owner = ownerOf(unit);
  const isApart = owner !== result.package && result.changed.every((one) => ownerOf(one) === owner);
  const more = WORDS.more(others);
  return [{ ...piece, note: isApart ? `${more} ${WORDS.inPackage(clean(owner))}` : more }];
}

/** Pieces under one call site, from the foot up. */
function piecesUnder(result: PackageResult, site: CallSite, base: string | null): readonly Piece[] {
  const steps = site.path.map((step, index) => stepPiece(result, site, index, step)).reverse();
  const change = changeUnder(result, site.changed ?? 0);
  /** The calls of the last step may lead to the change, so it is drawn on it. */
  if (isOpenEnded(result, site)) return [...change, ...steps];
  if (site.changed !== null) return change.length === 0 ? steps : [...change, ...steps.slice(1)];
  return steps.length === 0 ? [unresolvedPiece(site)] : aboveBase(site, steps, base);
}

const samePlace = (site: CallSite): string =>
  [site.file, site.reach, site.changed, ...site.path.map(unitKey), site.name].join('\n');

/** Calls in one file that take the same way down. They are one block, drawn from the first. */
interface Group {
  readonly site: CallSite;
  readonly sites: readonly number[];
}

function groupSites(callSites: readonly CallSite[]): readonly Group[] {
  const groups = Map.groupBy(callSites.entries(), ([, site]) => samePlace(site));
  return [...groups.values()].flatMap((entries) => {
    const [first] = entries;
    return first === undefined ? [] : [{ site: first[1], sites: entries.map(([index]) => index) }];
  });
}

function siteThread(result: PackageResult, { site, sites }: Group, base: string | null): Thread {
  const fate = fateOf(result, site);
  const pieces = piecesUnder(result, site, base);
  return {
    sites,
    fate,
    foot: pieces[0]?.id ?? site.name,
    pieces,
    file: filePiece(site, fate, sites.length - 1),
  };
}

/** What is left of the package. It names what is gone, because a file may fall over the gap. */
function slabPiece(result: PackageResult, gone: readonly string[]): Piece {
  const [first = ''] = gone;
  const name = `${clean(result.package)} ${clean(result.to)}`;
  const note = gone.length === 1 ? WORDS.isGone(clean(first)) : WORDS.areGone(gone.length);
  return { ...PLAIN, id: 'package', kind: 'inside', name, title: `${name}, ${note}`, note };
}

function gapPiece(result: PackageResult, name: string): Piece {
  const gone = WORDS.goneIn(clean(result.to));
  return {
    ...PLAIN,
    id: `gap/${name}`,
    kind: 'gap',
    name: clean(name),
    title: `${clean(name)}, ${gone}`,
    note: gone,
  };
}

interface Broken {
  readonly place: { readonly file: string; readonly line: number };
  readonly name: string;
  readonly sites: readonly number[];
}

function overGap(result: PackageResult, broken: readonly Broken[]): readonly Thread[] {
  const slab = slabPiece(result, [...new Set(broken.map(({ name }) => name))]);
  return broken.map(({ place, name, sites }) => ({
    sites,
    fate: 'falls',
    foot: slab.id,
    pieces: [slab, gapPiece(result, name)],
    file: filePiece({ ...place, name }, 'falls', Math.max(0, sites.length - 1)),
  }));
}

/** Files that import a name that is gone. They stand over a gap. */
function gapThreads(result: PackageResult, groups: readonly Group[]): readonly Thread[] {
  const removed = removedFrom(result);
  const over = groups.flatMap(({ site, sites }): readonly Broken[] => {
    const found = removedAt(result, site);
    if (found === undefined) return [];
    const name = found.name === 'default' ? site.name : found.name;
    return [{ place: site, name, sites }];
  });
  if (over.length > 0) return overGap(result, over);
  const unseen = removed.flatMap(({ name, uses }) =>
    uses.map((place): Broken => ({ place, name, sites: [] })),
  );
  return overGap(result, unseen);
}

export const cratePiece = (result: PackageResult): Piece => ({
  ...PLAIN,
  id: 'crate',
  kind: 'crate',
  name: `${clean(result.package)} ${clean(result.to)}`,
  title: `${clean(result.package)} ${clean(result.to)}, ${reasonNote(result.reason)}`,
  note: reasonNote(result.reason),
  rows: 3,
});

function crateThreads(result: PackageResult, groups: readonly Group[]): readonly Thread[] {
  const crate = cratePiece(result);
  return groups.map(({ site, sites }) => ({
    sites,
    fate: 'stays',
    foot: crate.id,
    pieces: [crate],
    file: filePiece(site, 'stays', sites.length - 1),
  }));
}

/** Every thread of a result, in the order of the call sites. */
export function threadsOf(result: PackageResult, base: string | null): readonly Thread[] {
  const groups = groupSites(result.callSites);
  if (result.kind === 'cannot_read') return crateThreads(result, groups);
  const gaps = result.kind === 'broken_import' ? gapThreads(result, groups) : [];
  const broken = new Set(gaps.flatMap(({ sites }) => sites));
  const rest = groups.filter(({ sites }) => !sites.some((site) => broken.has(site)));
  return [...gaps, ...rest.map((group) => siteThread(result, group, base))];
}
