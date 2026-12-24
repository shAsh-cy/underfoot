import { pathOf } from './files.ts';
import type { Forms } from './forms.ts';
import type { Linked } from './link.ts';
import type { LoadedFile } from './load.ts';
import { unitOfCode } from './marks.ts';
import { Moved, type Pair } from './moved.ts';
import type { FileUnit } from './program.ts';
import { uncounted } from './uncounted.ts';

/** Units of the old version and the units they became, and the other way round. */
export interface Pairs {
  readonly after: ReadonlyMap<FileUnit, FileUnit>;
  readonly before: ReadonlyMap<FileUnit, FileUnit>;
}

/** The files that one import of the user opens in each version. */
export type EntryPair = readonly [before: LoadedFile, after: LoadedFile];

interface Matching {
  readonly forms: Forms;
  readonly after: Map<FileUnit, FileUnit>;
  readonly before: Map<FileUnit, FileUnit>;
  readonly children: ReadonlyMap<FileUnit, readonly FileUnit[]>;
  /** Texts of units whose file is gone, so they can be anywhere now. */
  readonly arrived: ReadonlySet<string>;
}

const append = <K, T>(map: Map<K, T[]>, key: K, item: T): void => {
  const list = map.get(key);
  if (list === undefined) map.set(key, [item]);
  else list.push(item);
};

function childrenIn(...sides: readonly Linked[]): ReadonlyMap<FileUnit, readonly FileUnit[]> {
  const children = new Map<FileUnit, FileUnit[]>();
  for (const { homes } of sides) {
    for (const unit of homes.keys()) if (unit.parent !== null) append(children, unit.parent, unit);
  }
  return children;
}

/** The name without the part that comes from the unit around it. */
const ownName = (unit: FileUnit): string =>
  unit.parent === null ? unit.base : unit.base.slice(unit.parent.name.length);

function pair(matching: Matching, before: FileUnit, after: FileUnit): void {
  const work: Pair[] = [[before, after]];
  for (let next = work.pop(); next !== undefined; next = work.pop()) {
    const [old, now] = next;
    if (matching.after.has(old) || matching.before.has(now)) continue;
    matching.after.set(old, now);
    matching.before.set(now, old);
    work.push(...pairsInside(matching, old, now));
  }
}

/** Units written at the places where the code around them says `function` or `class`. */
function innerUnits(forms: Forms, unit: FileUnit): readonly (FileUnit | null)[] {
  const classes = forms.modelOf(unit)?.classes;
  return [...forms.of(unit).links.values()].flatMap(({ to, node }) =>
    to === 'inner' ? [unitOfCode(node) ?? classes?.get(node)?.unit ?? null] : [],
  );
}

/** When the code around them is the same, functions are paired by place, whatever their names. */
function pairsInside(matching: Matching, old: FileUnit, now: FileUnit): readonly Pair[] {
  const { forms, children } = matching;
  const byPlace: Pair[] = [];
  if (forms.textOf(old) === forms.textOf(now)) {
    const places = innerUnits(forms, now);
    innerUnits(forms, old).forEach((one, index) => {
      const other = places[index] ?? null;
      if (one !== null && other !== null) byPlace.push([one, other]);
    });
  }
  const taken = new Set(byPlace.flat());
  const isOpen = (unit: FileUnit): boolean => !taken.has(unit);
  const before = (children.get(old) ?? []).filter(isOpen);
  const after = (children.get(now) ?? []).filter(isOpen);
  const byName = pairsByName(matching, before, after);
  const named = new Set(byName.flat());
  const left = [before, after].map((list) => list.filter((unit) => !named.has(unit)));
  const byText = [forms.namedTextOf, forms.textOf].map((key) => key.bind(forms));
  return [...byPlace, ...byName, ...pairsBy(byText, left[0] ?? [], left[1] ?? [])];
}

/** The name without the number that a bundler gave it, which can be another one next time. */
const groupName = (unit: FileUnit): string => uncounted(ownName(unit));

/** Pairs units of one place by name. Units that share a name are paired by content first. */
function pairsByName(
  matching: Matching,
  before: readonly FileUnit[],
  after: readonly FileUnit[],
): readonly Pair[] {
  const groups = new Map<string, FileUnit[]>();
  for (const unit of after) append(groups, groupName(unit), unit);
  const old = new Map<string, FileUnit[]>();
  for (const unit of before) if (groups.has(groupName(unit))) append(old, groupName(unit), unit);
  return [...old].flatMap(([name, list]) => pairsInGroup(matching, list, groups.get(name) ?? []));
}

type Key = (unit: FileUnit) => string;

/** Pairs units with the same key, in order. Each key is tried on what the ones before it left. */
function pairsBy(
  keys: readonly Key[],
  before: readonly FileUnit[],
  after: readonly FileUnit[],
): readonly Pair[] {
  const pairs: Pair[] = [];
  let [open, rest] = [before, after];
  for (const key of keys) {
    if (open.length === 0 || rest.length === 0) break;
    const left = new Map<string, FileUnit[]>();
    for (const unit of rest) append(left, key(unit), unit);
    const found = open.flatMap((unit) => {
      const same = left.get(key(unit))?.shift();
      return same === undefined ? [] : [[unit, same] as const];
    });
    pairs.push(...found);
    const taken = new Set(found.flat());
    open = open.filter((unit) => !taken.has(unit));
    rest = rest.filter((unit) => !taken.has(unit));
  }
  return pairs;
}

const inOrder: Key = () => '';

function pairsInGroup(
  { forms }: Matching,
  before: readonly FileUnit[],
  after: readonly FileUnit[],
): readonly Pair[] {
  const isSingle = before.length === 1 && after.length === 1;
  if (isSingle) return pairsBy([inOrder], before, after);
  const contents: readonly Key[] = [forms.namedTextOf.bind(forms), forms.textOf.bind(forms)];
  // `float32` and `float64` can have the same content, and then the name decides.
  const keys = contents.flatMap((key): readonly Key[] => [
    (unit) => ownName(unit) + key(unit),
    key,
  ]);
  return pairsBy([...keys, ownName, inOrder], before, after);
}

/** Pairs units with a name that only one unit has in each version. */
function pairRenamedFiles(
  matching: Matching,
  before: readonly FileUnit[],
  after: readonly FileUnit[],
): void {
  const names = new Map<string, FileUnit[]>();
  for (const unit of after) append(names, `${unit.kind} ${unit.base}`, unit);
  const counts = new Map<string, number>();
  const nameOf = (unit: FileUnit): string => `${unit.kind} ${unit.base}`;
  for (const unit of before) counts.set(nameOf(unit), (counts.get(nameOf(unit)) ?? 0) + 1);
  for (const unit of before) {
    const [only, more] = names.get(nameOf(unit)) ?? [];
    if (only === undefined || more !== undefined || counts.get(nameOf(unit)) !== 1) continue;
    pair(matching, unit, only);
  }
}

/** Units at the top that can be found again by their text. */
const isWritten = ({ parent, parts }: FileUnit): boolean => parent === null && parts.length > 0;

const topLevel = ({ homes }: Linked, name: string): readonly FileUnit[] =>
  [...homes].flatMap(([unit, { pack }]) =>
    pack.name === name && isWritten(unit) && unit.kind !== 'load' ? [unit] : [],
  );

function pairFiles(matching: Matching, old: LoadedFile, now: LoadedFile): void {
  if (old.model === now.model) {
    for (const unit of old.model.units) {
      matching.after.set(unit, unit);
      matching.before.set(unit, unit);
    }
    return;
  }
  const outer = (file: LoadedFile): readonly FileUnit[] =>
    file.model.units.filter((unit) => unit.parent === null);
  const { forms, arrived } = matching;
  for (const [one, other] of pairsByName(matching, outer(old), outer(now))) {
    // A bundle can hold another unit under this name, and the old one as `name2`.
    const isOther = arrived.size > 0 && arrived.has(forms.textOf(other));
    if (!isOther || forms.textOf(one) === forms.textOf(other)) pair(matching, one, other);
  }
}

/** Finds the unit of the new version that each unit of the old version became. */
export function matchUnits(
  before: Linked,
  after: Linked,
  forms: Forms,
  entries: readonly EntryPair[],
): Pairs {
  const children = childrenIn(before, after);
  const now = new Map([...after.world.program.files.values()].map((file) => [pathOf(file), file]));
  const gone = [...before.world.program.files.values()].filter((file) => !now.has(pathOf(file)));
  const lost = gone.flatMap(({ model }) => model.units.filter(isWritten));
  const arrived = new Set(lost.map((unit) => forms.textOf(unit)));
  const matching: Matching = { forms, after: new Map(), before: new Map(), children, arrived };
  for (const file of before.world.program.files.values()) {
    const same = now.get(pathOf(file));
    if (same !== undefined) pairFiles(matching, file, same);
  }
  // The entry can move, for example into a folder. It still loads first.
  for (const [old, now] of entries) pair(matching, old.model.frame.load, now.model.frame.load);
  for (const { name } of after.world.program.packages) {
    const old = topLevel(before, name).filter((unit) => !matching.after.has(unit));
    if (old.length === 0) continue;
    const added = topLevel(after, name).filter((unit) => !matching.before.has(unit));
    for (const [unit, other] of new Moved(forms, old, added).pairs) pair(matching, unit, other);
    const open = old.filter((unit) => !matching.after.has(unit));
    pairRenamedFiles(
      matching,
      open,
      added.filter((unit) => !matching.before.has(unit)),
    );
  }
  return { after: matching.after, before: matching.before };
}
