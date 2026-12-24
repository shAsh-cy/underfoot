import { type AstNode, isFunction } from './ast.ts';
import { bodyChange, type Difference } from './compare.ts';
import { compareConstructor, isAskedOutside } from './constructors.ts';
import { type Definition, type Holder, isHolder } from './holders.ts';
import type { Connected, Linked } from './link.ts';
import { isListed, namesOf } from './lost.ts';
import { unitOfCode } from './marks.ts';
import { targetsOfDefinitions } from './meaning.ts';
import { basesOf, holderOf, isMaker, membersOf, unitOfMaker } from './members.ts';
import type { FileUnit } from './program.ts';
import type { ChangeKind } from './result.ts';
import type { Sameness, Sides } from './same.ts';
import { unwrap } from './shapes.ts';
import { firstOf, lineOf, literalsIn, otherBase, otherEntry } from './tables.ts';
import { isPlace, isUnit, type Target } from './targets.ts';
import { instancesOf, type World } from './world.ts';

/** Members that built-in code asks every object for. */
const PROTOCOL = new Set([
  'then',
  'toJSON',
  'toString',
  'valueOf',
  '@@asyncIterator',
  '@@hasInstance',
  '@@iterator',
  '@@toPrimitive',
]);

/** Units of the classes and constructors that something in this version asked for. */
const makersIn = ({ world }: Linked): readonly FileUnit[] =>
  [...world.holders.values()].filter(isMaker).flatMap((holder) => unitOfMaker(holder) ?? []);

/** Finds the class or function of a unit, also when nothing in this version asked for it. */
export function holders({ world }: Linked): (unit: FileUnit) => Holder | null {
  const classes = new Map([...world.classes].map(([node, { unit }]) => [unit, node]));
  return (unit) => {
    const node = unit.info?.node ?? classes.get(unit);
    return node === undefined ? null : holderOf(world, node);
  };
}

const isBody = ({ value, accessor }: Definition): boolean =>
  accessor !== null || isFunction(unwrap(value));

interface Extra {
  readonly name: string;
  readonly node: AstNode;
  /** The code of the member, when it has a unit of its own. */
  readonly unit: FileUnit | null;
}

interface Asked {
  /** Names that some code reads from a value that is not known. */
  readonly guessed: ReadonlySet<string>;
  /** True for code that the other version has as well, under any name. */
  readonly isPaired: (unit: FileUnit) => boolean;
}

/** True when code that already exists runs this member in place of another one, or of none. */
function isNoticed(
  world: World,
  holder: Holder,
  { name, unit }: Extra,
  { guessed, isPaired }: Asked,
): boolean {
  if (PROTOCOL.has(name) || guessed.has(name)) return true;
  if (isAskedOutside(world, holder, name, unit !== null && isPaired(unit))) return true;
  return basesOf(world, holder)
    .filter(isHolder)
    .some((base) => membersOf(world, base, name).definitions.length > 0);
}

/** Members that one version of an object has and the other one does not. */
function onlyIn(world: World, holder: Holder, other: Holder, asked: Asked): readonly Extra[] {
  return [...holder.members].flatMap(([name, definitions]) => {
    const first = definitions[0];
    if (other.members.has(name) || first === undefined) return [];
    const isField = first.unit?.kind === 'binding' && holder.kind === 'instance';
    const unit = first.unit ?? unitOfCode(unwrap(first.value));
    const extra = { name, node: first.value, unit };
    const isCalled = definitions.some(isBody) && isNoticed(world, holder, extra, asked);
    const isUsed = isField || isCalled || asked.guessed.has(name) || name === 'prototype';
    return isUsed ? [extra] : [];
  });
}

/** Data that a member is set to is compared where it is set. */
const isCode = (target: Target): boolean => isPlace(target) || isUnit(target);

/**
 * Members that both versions have and that lead to other code now. Members with code of their own
 * are compared as units.
 */
function movedIn(
  { before, after }: Sides,
  sameness: Sameness,
  [earlier, holder]: Pair,
): readonly Extra[] {
  return [...holder.members].flatMap(([name, definitions]) => {
    const old = earlier.members.get(name) ?? [];
    const first = definitions[0];
    if (first === undefined || first.unit !== null || old.length === 0) return [];
    const was = targetsOfDefinitions(before.world, old);
    const now = targetsOfDefinitions(after.world, definitions);
    if (![...was, ...now].some(isCode) || sameness.targetChange(was, now, true) === null) return [];
    return [{ name, node: first.value, unit: null }];
  });
}

/** What ran in the old version where the new one has a member of its own. */
function replacedBy(world: World, holder: Holder, name: string): FileUnit | null {
  const [found] = membersOf(world, holder, name).definitions;
  return found === undefined ? null : unitOfCode(unwrap(found.value));
}

type Pair = readonly [before: Holder, after: Holder];

interface Maker {
  readonly old: FileUnit;
  readonly now: FileUnit;
  /** The object in both versions. A class or constructor has its instances as well. */
  readonly sides: readonly Pair[];
}

const changes: readonly ChangeKind[] = ['resolves_elsewhere'];

interface Added {
  /** New members with code of their own. */
  readonly own: readonly Difference[];
  readonly rest: readonly Extra[];
}

function addedTo(
  { before, after, pairs }: Sides,
  guessed: ReadonlySet<string>,
  { sides, old }: Maker,
): Added {
  const own: Difference[] = [];
  const rest: Extra[] = [];
  const asked: Asked = { guessed, isPaired: (unit) => pairs.before.has(unit) };
  for (const [earlier, holder] of sides) {
    for (const extra of onlyIn(after.world, holder, earlier, asked)) {
      const { name, node, unit } = extra;
      if (unit === null || pairs.before.has(unit) || !after.homes.has(unit)) rest.push(extra);
      else {
        const replaced = replacedBy(before.world, earlier, name) ?? old;
        const change = bodyChange(replaced, unit, lineOf(null, replaced), lineOf(node, unit));
        own.push({ ...change, changes, names: [name] });
      }
    }
  }
  return { own, rest };
}

function compareMaker(
  sides: Sides,
  sameness: Sameness,
  guessed: ReadonlySet<string>,
  maker: Maker,
): readonly Difference[] {
  const { old, now } = maker;
  const { own: members, rest: added } = addedTo(sides, guessed, maker);
  const [makers] = maker.sides;
  const own = [...(makers === undefined ? [] : compareConstructor(old, now, makers)), ...members];
  const rest = [...added, ...maker.sides.flatMap((pair) => movedIn(sides, sameness, pair))];
  const asked: Asked = { guessed, isPaired: (unit) => sides.pairs.after.has(unit) };
  const gone = maker.sides.flatMap(([one, other]) => onlyIn(sides.before.world, one, other, asked));
  const units = [old, now] as const;
  const entry = firstOf(maker.sides, (holders) => {
    const table = { sides, sameness, units, holders };
    return otherEntry(table) ?? otherBase(table);
  });
  if (rest.length + gone.length === 0 && entry === null) return own;
  const [first, last] = [gone, rest].map((list) => list[0]?.node);
  const change = bodyChange(
    old,
    now,
    lineOf(first ?? entry?.before, old),
    lineOf(last ?? entry?.after, now),
  );
  const names = [...rest, ...gone].map(({ name }) => name);
  return [...own, { ...change, changes, names }];
}

/**
 * A class changes for its users when it gets a method that replaces an inherited one, or that
 * other code looks for by name. No body differs then. The new method is the changed unit, or the
 * class when a method is gone or has no unit of its own.
 */
export function compareMakers(
  sides: Sides,
  { edges, charging }: Connected,
  sameness: Sameness,
  isOpen: (unit: FileUnit) => boolean,
): readonly Difference[] {
  const { pairs, before, after } = sides;
  const [oldHolder, newHolder] = [holders(before), holders(after)];
  const guessed = new Set([...edges.values()].flatMap((one) => [...one.guessed]));
  const units = [
    ...makersIn(after),
    ...makersIn(before).flatMap((old) => pairs.after.get(old) ?? []),
  ];
  const made = [...new Set(units)].flatMap((now): readonly Maker[] => {
    const old = pairs.before.get(now);
    if (old === undefined) return [];
    const [known, holder] = [oldHolder(old), newHolder(now)];
    if (known === null || holder === null) return [];
    const instances = [instancesOf(before.world, known), instancesOf(after.world, holder)] as const;
    return [{ old, now, sides: [[known, holder], instances] }];
  });
  return [...made, ...objectPairs(sides, charging.exported)]
    .filter(({ now }) => isOpen(now))
    .flatMap((one) => compareMaker(sides, sameness, guessed, one));
}

/** The names of a class, a function or an instance that nothing in the new version has. */
function lostNames({ after }: Sides, old: Holder, now: Holder): Extra[] {
  return namesOf(old).flatMap((name) => {
    const node = old.members.get(name)?.[0]?.value;
    const isGone = membersOf(after.world, now, name).definitions.length === 0;
    return isGone && node !== undefined ? [{ name, node, unit: null }] : [];
  });
}

/**
 * Classes and functions that lost a member, for code that can ask for any of them. Everything that
 * holds the object is told, because nothing shows which member it needs.
 */
export function compareTaken(sides: Sides, whole: ReadonlySet<Holder>): readonly Difference[] {
  const { before } = sides;
  const holderIn = holders(before);
  return [...whole].flatMap((holder) => {
    const now = unitOfMaker(holder);
    const old = now === null ? undefined : sides.pairs.before.get(now);
    const maker = old === undefined ? null : holderIn(old);
    if (now === null || old === undefined || maker === null) return [];
    const earlier = holder.kind === 'instance' ? instancesOf(before.world, maker) : maker;
    const lost = lostNames(sides, earlier, holder);
    if (lost.length === 0) return [];
    const change = bodyChange(old, now, lineOf(lost[0]?.node, old), lineOf(null, now));
    const kind = isListed(before.world, earlier) ? 'no_longer_resolves' : 'resolves_elsewhere';
    return [{ ...change, changes: [kind], names: lost.map(({ name }) => name) }];
  });
}

/** Objects in variables. What a module exports has names of its own. */
function objectPairs(
  { before, after, pairs }: Sides,
  exported: ReadonlySet<Holder>,
): readonly Maker[] {
  const known = literalsIn(before);
  return [...literalsIn(after)].flatMap(([now, node]) => {
    const old = pairs.before.get(now);
    const earlier = old === undefined ? undefined : known.get(old);
    const holder = holderOf(after.world, node);
    if (old === undefined || earlier === undefined || exported.has(holder)) return [];
    return [{ old, now, sides: [[holderOf(before.world, earlier), holder]] }];
  });
}
