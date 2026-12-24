import {
  type Definition,
  type Heirs,
  type Holder,
  isHolder,
  UNKNOWN,
  type Value,
} from './holders.ts';
import { infoOf } from './marks.ts';
import { basesOf, holderOf, holdersBehind, isMaker } from './members.ts';
import { receiverValues } from './self.ts';
import { definitionValues, valuesOf } from './values.ts';
import { instancesOf, type World } from './world.ts';

/** A name that more heirs define than this stands for every member of that name. */
const MOST_HEIRS = 100;

/** Objects whose methods were stored under a name of another object: `b.run = a.run`. */
function lendersOf(world: World, holder: Holder): readonly Value[] {
  const borrowed = [...holder.members.values()]
    .flat()
    .filter(({ value, accessor }) => value.type === 'MemberExpression' && accessor === null);
  return borrowed
    .flatMap(({ value }) => valuesOf(world, value))
    .flatMap((value) => {
      const info = value.kind === 'function' && value.node !== null ? infoOf(value.node) : null;
      return info === null || info.receiver === null ? [] : receiverValues(world, info);
    })
    .filter((lender) => lender !== holder);
}

const copiedInto = (world: World, { copies }: Holder): readonly Holder[] =>
  copies.flatMap((source) => valuesOf(world, source)).filter(isHolder);

/** Objects that take over members of each object: instances of derived classes, and mixins. */
export function derivedHolders(world: World): ReadonlyMap<Holder, readonly Holder[]> {
  for (const { model } of world.program.files.values()) {
    for (const node of [...model.classes.keys(), ...model.literals]) holderOf(world, node);
  }
  const direct = new Map<Holder, Set<Holder>>();
  const makers = [...world.holders.values()].filter(isMaker);
  const instances = makers.map((one) => instancesOf(world, one));
  for (const holder of [...world.holders.values(), ...instances]) {
    const copied = copiedInto(world, holder);
    const all = [...basesOf(world, holder), ...copied, ...lendersOf(world, holder)];
    for (const base of all.filter(isHolder)) {
      const takers = direct.get(base) ?? new Set();
      direct.set(base, takers.add(holder));
    }
  }
  const derived = new Map<Holder, readonly Holder[]>();
  for (const holder of direct.keys()) {
    const all = new Set(direct.get(holder));
    for (const one of all) for (const next of direct.get(one) ?? []) all.add(next);
    all.delete(holder);
    derived.set(holder, [...all]);
  }
  return derived;
}

/** A derived object finds a member in what was copied into it before it asks its base. */
function takersIn(world: World, of: Holder, derived: readonly Holder[]): readonly Holder[] {
  const copied = derived.flatMap((one) => copiedInto(world, one));
  const behind = copied.flatMap((one) => [...holdersBehind(world, one)]).filter(isHolder);
  const all = new Set([...derived, ...behind]);
  all.delete(of);
  return [...all];
}

/** Notes for every object what `this` can also be in its methods. */
export function findHeirs(
  world: World,
  derived: ReadonlyMap<Holder, readonly Holder[]>,
): ReadonlyMap<Holder, Heirs> {
  const found = new Map<Holder, Heirs>();
  const add = (of: Holder, takers: readonly Holder[]): void => {
    if (takers.length > 0) found.set(of, { kind: 'heirs', of, takers });
  };
  for (const [of, takers] of derived) if (!isMaker(of)) add(of, takersIn(world, of, takers));
  for (const maker of [...world.holders.values()].filter(isMaker)) {
    const made = derived.get(instancesOf(world, maker)) ?? [];
    const makers = made.flatMap((one) => one.maker ?? []);
    const own = takersIn(world, maker, derived.get(maker) ?? []);
    add(maker, [...new Set([...own, ...makers])]);
  }
  return found;
}

/** The members of all heirs by their names. Worked out once, because much code reads `this`. */
const NAMED = new WeakMap<Heirs, ReadonlyMap<string, readonly Definition[]>>();

function namedIn(heirs: Heirs): ReadonlyMap<string, readonly Definition[]> {
  const known = NAMED.get(heirs);
  if (known !== undefined) return known;
  const named = new Map<string, Definition[]>();
  for (const { members } of heirs.takers) {
    for (const [name, definitions] of members) {
      const list = named.get(name);
      if (list === undefined) named.set(name, [...definitions]);
      else list.push(...definitions);
    }
  }
  NAMED.set(heirs, named);
  return named;
}

/** What the heirs have under a name. Null when these are too many to look at one by one. */
export function heirMembers(heirs: Heirs, name: string): readonly Definition[] | null {
  const found = namedIn(heirs).get(name) ?? [];
  return found.length > MOST_HEIRS ? null : found;
}

const heirsOf = ({ heirs }: World, holder: Holder | null): readonly Value[] => {
  const found = holder === null ? undefined : heirs.get(holder);
  return found === undefined ? [] : [found];
};

/** `this` stands for its own object and for all that are derived from it. */
export const withHeirs = (world: World, values: readonly Value[]): readonly Value[] =>
  world.heirs.size === 0
    ? values
    : values.flatMap((one) => (isHolder(one) ? [one, ...heirsOf(world, one)] : [one]));

/** What `value.name` is for the heirs of an object. */
export function heirValues(world: World, heirs: Heirs, name: string): readonly Value[] {
  const { of } = heirs;
  if (name === 'constructor' && of.kind === 'instance') return heirsOf(world, of.maker);
  if (name === 'prototype' && isMaker(of)) return heirsOf(world, instancesOf(world, of));
  const definitions = heirMembers(heirs, name);
  return definitions === null ? [UNKNOWN] : definitionValues(world, definitions);
}

/** What `new` makes of the classes that are derived from one. */
export const heirInstances = (world: World, { of }: Heirs): readonly Value[] =>
  isMaker(of) ? heirsOf(world, instancesOf(world, of)) : [UNKNOWN];
