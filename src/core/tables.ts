import { type AstNode, nodeAt, nodesAt, staticKey } from './ast.ts';
import { canonicalOf } from './canonical.ts';
import { bodyChange, compareLinks, type Difference } from './compare.ts';
import { hasOtherFlags } from './flags.ts';
import { type Definition, type Holder, isHolder } from './holders.ts';
import type { Linked } from './link.ts';
import { namesOf } from './lost.ts';
import { targetsOfDefinitions } from './meaning.ts';
import { holderOf, holdersBehind, membersOf } from './members.ts';
import type { FileUnit } from './program.ts';
import type { Sameness, Sides } from './same.ts';
import { isUnit, type Target } from './targets.ts';
import { exportsOf, type World } from './world.ts';

/** One object or module in both versions, with the unit that stands for its members. */
interface Table {
  readonly sides: Sides;
  readonly sameness: Sameness;
  readonly units: readonly [before: FileUnit, after: FileUnit];
  readonly holders: readonly [before: Holder, after: Holder];
}

/** Where a table was filled differently, as far as one place can be named. */
interface Place {
  /** The member, when it has a name and leads to something else now. */
  readonly name?: string;
  readonly before: AstNode | null;
  readonly after: AstNode | null;
}

/** True when both expressions have the same text, and their names mean the same. */
function isSameText({ sameness, units, sides }: Table, old: AstNode, now: AstNode): boolean {
  const [before, after] = [old, now].map((node, index) => {
    const unit = units[index] ?? units[0];
    return canonicalOf(unit, sides.forms.modelOf(unit)?.claimed ?? new Set(), [node]);
  });
  if (before === undefined || after === undefined) return false;
  if (before.tokens.join('\n') !== after.tokens.join('\n')) return false;
  return compareLinks(sameness, before, after, before.tokens.length).first === null;
}

const isInner = (target: Target | undefined): target is FileUnit =>
  target !== undefined && isUnit(target) && target.kind === 'function';

/** Values with a unit of their own are compared there. Here it counts which one is stored. */
function isSameValue(
  table: Table,
  old: readonly Definition[],
  now: readonly Definition[],
): boolean {
  const { sides, sameness } = table;
  const was = targetsOfDefinitions(sides.before.world, old);
  const targets = targetsOfDefinitions(sides.after.world, now);
  const [first, second] = [was[0], targets[0]];
  if (was.length + targets.length === 2 && isInner(first) && isInner(second)) {
    return sameness.isSameInner(first, second);
  }
  if (sameness.targetChange(was, targets, true) !== null) return false;
  if (![...was, ...targets].every((one) => one === 'data')) return true;
  return old.every((one, index) => {
    const other = now[index];
    return other === undefined || isSameText(table, one.value, other.value);
  });
}

function isSameEntry(table: Table, old: Definition, now: Definition): boolean {
  const keys = [old.key ?? null, now.key ?? null] as const;
  if (!isSameValue(table, [old], [now])) return false;
  return keys[0] === null || keys[1] === null || isSameText(table, keys[0], keys[1]);
}

/** `Object.assign(a, b)` that copies from something else now. */
const otherCopy = (table: Table): Place | null => otherIn(table, ({ copies }) => copies);

/** `inherits(A, B)` with another base than before. */
export const otherBase = (table: Table): Place | null => otherIn(table, ({ bases }) => bases);

function otherIn(table: Table, list: (holder: Holder) => readonly AstNode[]): Place | null {
  const [old, now] = table.holders.map(list);
  for (let index = 0; index < Math.max(old?.length ?? 0, now?.length ?? 0); index += 1) {
    const [before, after] = [old?.[index] ?? null, now?.[index] ?? null];
    const isSame = before !== null && after !== null && isSameText(table, before, after);
    if (!isSame) return { before, after };
  }
  return null;
}

/** Entries whose names were computed, and those among them whose name was found out. */
const entriesOf = ({ dynamic, members }: Holder): readonly Definition[] => [
  ...dynamic,
  ...new Set([...members.values()].flat().filter(({ key }) => (key ?? null) !== null)),
];

/** The first entry with a computed name that only one version has. */
export function otherEntry(table: Table): Place | null {
  const [before, after] = table.holders;
  if (before.dynamic.length + after.dynamic.length === 0) return null;
  const rest = [...entriesOf(after)];
  const lost = entriesOf(before).filter((old) => {
    const index = rest.findIndex((now) => isSameEntry(table, old, now));
    if (index >= 0) rest.splice(index, 1);
    return index < 0;
  });
  const gone = lost.find((one) => before.dynamic.includes(one));
  const added = rest.find((one) => after.dynamic.includes(one));
  if (gone === undefined && added === undefined) return null;
  return { before: gone?.value ?? null, after: added?.value ?? null };
}

/** The names of an object, and for a module also those that it passes on with a star. */
function namesIn(world: World, holder: Holder): readonly string[] {
  const hasStars = (holder.module?.stars.length ?? 0) > 0;
  const holders = hasStars ? [...holdersBehind(world, holder)].filter(isHolder) : [holder];
  return holders.flatMap(namesOf).filter((name) => name !== '__esModule');
}

/** The first member that only one version has, or that leads to something else now. */
function otherMember(table: Table): Place | null {
  const { sides, holders } = table;
  const worlds = [sides.before.world, sides.after.world] as const;
  const names = holders.flatMap((holder, index) => namesIn(worlds[index] ?? worlds[0], holder));
  for (const name of new Set(names)) {
    const old = membersOf(worlds[0], holders[0], name).definitions;
    const now = membersOf(worlds[1], holders[1], name).definitions;
    if (isSameValue(table, old, now) && !hasOtherFlags(old, now)) continue;
    const place = { before: old[0]?.value ?? null, after: now[0]?.value ?? null };
    return old.length === 0 || now.length === 0 ? place : { ...place, name };
  }
  return null;
}

/** Objects inside of a literal that have no unit of their own, in the order of the source. */
function literalsInside(world: World, literal: AstNode): readonly Holder[] {
  return nodesAt(literal, 'properties').flatMap((property) => {
    const value = nodeAt(property, 'value');
    if (value?.type !== 'ObjectExpression' || world.dataUnits.has(value)) return [];
    return [holderOf(world, value), ...literalsInside(world, value)];
  });
}

/** The same for both versions, as long as the literals say the same. */
function tablesInside(table: Table): readonly Table[] {
  const { sides, units, holders } = table;
  const [old, now] = [holders[0].node, holders[1].node];
  if (old?.type !== 'ObjectExpression' || now?.type !== 'ObjectExpression') return [];
  if (sides.forms.textOf(units[0]) !== sides.forms.textOf(units[1])) return [];
  const inner = literalsInside(sides.after.world, now);
  return literalsInside(sides.before.world, old).flatMap((one, index) => {
    const other = inner[index];
    return other === undefined ? [] : [{ ...table, holders: [one, other] as const }];
  });
}

/** The keys that a literal writes, in the order in which code finds them. */
function writtenKeys({ node }: Holder): readonly string[] {
  if (node?.type !== 'ObjectExpression') return [];
  const keys = nodesAt(node, 'properties').map((one) =>
    one.type === 'SpreadElement' ? '...' : (staticKey(one, 'key') ?? '[]'),
  );
  return [...new Set(keys)];
}

/** Members that are added later come behind the others. */
const keysIn = (holder: Holder): string =>
  [...new Set([...writtenKeys(holder), ...namesOf(holder)])].join('\n');

/** Compilers list the exports of a module in an order of their own. */
const isOrdered = ({ kind, module }: Holder): boolean =>
  kind === 'object' || (module !== null && !module.esm && !module.interop);

/** True when an object that is read as a whole got or lost members, or has them in another order. */
function hasOtherKeys({ units, sides, holders }: Table): boolean {
  if (!holders.every(isOrdered)) return false;
  const isKnown = holders[1].module !== null || sides.forms.modelOf(units[1])?.tables.has(units[1]);
  return isKnown === true && keysIn(holders[0]) !== keysIn(holders[1]);
}

/** What code that takes the whole object sees, apart from the units that its members have. */
function placeOf(table: Table): Place | null {
  if (hasOtherKeys(table)) return { before: null, after: null };
  return firstOf(
    [table, ...tablesInside(table)],
    (one) => otherCopy(one) ?? otherEntry(one) ?? otherMember(one),
  );
}

export function firstOf<From, To>(
  list: readonly From[],
  find: (one: From) => To | null,
): To | null {
  for (const one of list) {
    const found = find(one);
    if (found !== null) return found;
  }
  return null;
}

/** The literal of each unit like `const a = {}`. */
export const literalsIn = ({ world }: Linked): ReadonlyMap<FileUnit, AstNode> =>
  new Map(
    [...world.dataUnits]
      .filter(([{ type }]) => type === 'ObjectExpression')
      .map(([node, unit]) => [unit, node]),
  );

/** The object or the module that each of these units stands for. */
function tablesIn(linked: Linked): ReadonlyMap<FileUnit, Holder> {
  const { world } = linked;
  const models = [...world.program.files.values()].map(({ model }) => model);
  const modules = models.flatMap(({ frame, wrapped }) => [frame.module, ...wrapped.values()]);
  return new Map([
    ...[...literalsIn(linked)].map(([unit, node]) => [unit, holderOf(world, node)] as const),
    ...modules.map((module) => [module.table, exportsOf(world, module)] as const),
  ]);
}

/** Objects that some code takes as a whole also change when one of their members does. */
export function compareTables(
  sides: Sides,
  sameness: Sameness,
  whole: ReadonlySet<Holder>,
): readonly Difference[] {
  const known = tablesIn(sides.before);
  const tables = tablesIn(sides.after);
  const taken = new Set([...whole].flatMap(({ module, unit }) => module?.table ?? unit ?? []));
  return [...taken].flatMap((now) => {
    const holder = tables.get(now);
    const old = sides.pairs.before.get(now);
    const earlier = old === undefined ? undefined : known.get(old);
    if (holder === undefined || old === undefined || earlier === undefined) return [];
    const place = placeOf({ sides, sameness, units: [old, now], holders: [earlier, holder] });
    if (place === null) return [];
    const { name, before, after } = place;
    const change = bodyChange(old, now, lineOf(before, old), lineOf(after, now));
    return [
      name === undefined ? change : { ...change, changes: ['resolves_elsewhere'], names: [name] },
    ];
  });
}

/** The line of a place, or the first line of the unit when there is no such place. */
export const lineOf = (node: AstNode | null | undefined, { parts }: FileUnit): number =>
  (node ?? parts[0])?.loc.start.line ?? 1;
