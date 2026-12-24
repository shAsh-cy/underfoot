import { chargeListing } from './added.ts';
import { type AstNode, nodeAt, staticKey } from './ast.ts';
import {
  addAll,
  type Bill,
  type Charging,
  charge,
  type Guess,
  isFirst,
  openBill,
  type Use,
} from './bill.ts';
import { COMMON_MEMBERS, GLOBAL_OBJECTS } from './builtins.ts';
import { chargeDefinition, chargeGlobal, chargeValue, noteFillers } from './charge.ts';
import { chargeConstruct, chargeFunction, chargeOutside } from './construct.ts';
import { heirMembers } from './heirs.ts';
import { type Definition, type Heirs, type Holder, isHolder, type Value } from './holders.ts';
import { keyOf } from './keys.ts';
import { variableOf } from './marks.ts';
import { allMembers, dynamicMembers, holdersBehind, isMaker, membersOf } from './members.ts';
import { chargeExports } from './outcome.ts';
import { ANY } from './pattern.ts';
import { type FileUnit, isUnparsed } from './program.ts';
import type { Grade } from './result.ts';
import { chargeGetters } from './setters.ts';
import { memberValues, valuesOf } from './values.ts';
import type { World } from './world.ts';

/** Members that every object has, or that only pass the object itself on. */
const SKIPPED = new Set(['prototype', 'constructor', 'exports', '__proto__']);

/** Charges a value that is already known, without the names that led to it. */
export function chargeHeld(bill: Bill, value: Value, grade: Grade): void {
  if (value.kind === 'class' || value.kind === 'heirs') chargeConstruct(bill, [value], grade);
  else if (value.kind === 'function') {
    if (value.node !== null) chargeFunction(bill, value.node, grade);
  } else if (value.kind === 'module') chargeWhole(bill, value, 'name');
  else if (value.kind === 'object') chargeWhole(bill, value, grade);
}

/** Charges which members there are, in an object and in the ones that it takes members from. */
export function chargeTables(bill: Bill, holder: Holder, grade: Grade): void {
  const { world, whole } = bill.charging;
  for (const one of holdersBehind(world, holder)) {
    if (one.kind !== 'object' && one.kind !== 'module') continue;
    charge(bill, one.module?.table ?? one.unit, grade);
    whole.add(one);
  }
}

/** Code that asks whether a value has a member of some name. */
export function chargeNames(bill: Bill, values: readonly Value[], grade: Grade): void {
  for (const value of values.filter(isHolder)) chargeTables(bill, value, grade);
}

/** Everything an object carries, for code that can use any of its members. */
export function chargeWhole(bill: Bill, holder: Holder, grade: Grade): void {
  if (!isFirst(bill, holder, grade, 'value')) return;
  chargeUnread(bill, holder, grade);
  noteFillers(bill, holder);
  chargeTables(bill, holder, grade);
  for (const definition of allMembers(bill.charging.world, holder)) {
    chargeDefinition(bill, definition, grade, 'value');
  }
}

/** A module that could not be parsed can do anything. */
function chargeUnread(bill: Bill, holder: Holder, grade: Grade): void {
  const load = holder.module?.load;
  if (load !== undefined && isUnparsed(load)) charge(bill, load, grade);
}

/**
 * `table[key]`: every member of a known table can be meant. A function or an instance is not a
 * table. There a key selects a method, so members that only hold data are left out.
 */
function chargeAnyMember(bill: Bill, value: Value, grade: Grade, use: Use): void {
  if (!isHolder(value)) return;
  const isTable = value.kind === 'object' || value.kind === 'module';
  if (isTable && use !== 'base') chargeWhole(bill, value, grade);
  else if (isTable) {
    chargeTables(bill, value, grade);
    for (const one of allMembers(bill.charging.world, value)) {
      chargeDefinition(bill, one, grade, 'base');
    }
  } else if (use !== 'base') {
    chargeListing(bill, value);
    bill.charging.whole.add(value);
    for (const one of allMembers(bill.charging.world, value)) {
      chargeDefinition(bill, one, 'name', 'call');
    }
  }
}

/** Charges one member of a known value. True when the lookup is certain to be complete. */
function chargeKnown(bill: Bill, value: Holder, name: string, grade: Grade, use: Use): boolean {
  const { world, names } = bill.charging;
  const { definitions, isOpen } = membersOf(world, value, name);
  chargeUnread(bill, value, grade);
  noteFillers(bill, value);
  // The order of `{ ...a, ...b }` decides which of two members it gets.
  if (value.copies.length > 0 && value.unit !== null) bill.setters.add(value.unit);
  for (const one of definitions) chargeDefinition(bill, one, grade, use);
  for (const one of dynamicMembers(world, value)) chargeDefinition(bill, one, 'name', use);
  // A namespace of an ES module is closed: a name it does not have does not exist.
  if (definitions.length === 0 || isOpen) {
    chargeOutside(bill, value);
    return value.module?.esm === true;
  }
  for (const one of names.loose(name)) chargeDefinition(bill, one, 'name', use);
  return true;
}

/** `this.a` where `this` is an object of a derived class. */
function chargeHeirs(bill: Bill, heirs: Heirs, name: string, use: Use): void {
  if (SKIPPED.has(name)) return;
  const definitions = heirMembers(heirs, name);
  if (definitions === null) chargeByName(bill, name, use);
  else for (const one of definitions) chargeDefinition(bill, one, 'name', use);
}

/** Charges `value.name` for a value without members of its own. True when nothing is missing. */
function chargePlain(bill: Bill, value: Value, name: string, grade: Grade, use: Use): boolean {
  switch (value.kind) {
    case 'unknown':
      return false;
    case 'heirs':
      chargeHeirs(bill, value, name, use);
      return true;
    case 'host':
      if (name === 'exports') chargeExports(bill, value.module, grade, use);
      return name === 'exports';
    case 'builtin':
      if (GLOBAL_OBJECTS.has(value.path)) chargeGlobal(bill, name, use);
      return true;
    default:
      return true;
  }
}

/** Charges `value.name` for every value it can be read from. */
export function chargeLookup(
  bill: Bill,
  values: readonly Value[],
  name: string,
  grade: Grade,
  use: Use,
): void {
  const found = values.map((value) =>
    isHolder(value)
      ? chargeKnown(bill, value, name, grade, use)
      : chargePlain(bill, value, name, grade, use),
  );
  const isSure = found.length > 0 && !found.includes(false);
  if (!isSure && !SKIPPED.has(name)) chargeByName(bill, name, use);
}

/** The value is not known, so every member of that name in the package counts. */
export function chargeByName({ guesses, isUser }: Bill, name: string, use: Use): void {
  const key = `${isUser ? 'user' : 'own'} ${use} ${name}`;
  if (!guesses.has(key)) guesses.set(key, { name, use });
}

/** Members whose names are only known at run time can be meant by every name. */
function foundDynamic(charging: Charging, use: Use, isUser: boolean): Bill {
  const key = `dynamic ${isUser ? 'user' : 'own'} ${use}`;
  const known = charging.found.get(key);
  if (known !== undefined) return known;
  const bill = openBill(charging, isUser);
  charging.found.set(key, bill);
  for (const one of charging.names.dynamic) chargeDefinition(bill, one, 'name', use);
  return bill;
}

/** Works out a guess once, because much code in a package reads members of the same name. */
function foundFor(charging: Charging, key: string, { name, use }: Guess, isUser: boolean): Bill {
  const known = charging.found.get(key);
  if (known !== undefined) return known;
  const bill = openBill(charging, isUser);
  charging.found.set(key, bill);
  for (const one of charging.names.named(name, isUser)) chargeDefinition(bill, one, 'name', use);
  // `table[name] = a` hardly ever stores something under a symbol that the language asks for.
  const isBuiltIn = COMMON_MEMBERS.has(name) || name.startsWith('@@');
  if (isBuiltIn && !isUser) return bill;
  addAll(bill, foundDynamic(charging, use, isUser));
  return bill;
}

/** Functions behind the calls of `value.name()` where the value is not known. */
export function calledByName({ charging, guesses, isUser }: Bill): ReadonlySet<FileUnit> {
  const called = [...guesses].filter(([, { use }]) => use === 'call');
  const found = called.map(([key, guess]) => foundFor(charging, key, guess, isUser));
  return new Set(found.flatMap(({ units }) => [...units.keys()]));
}

/** Adds the units behind all guesses, and gives everything that the bill holds. */
export function settle(bill: Bill): ReadonlyMap<FileUnit, Grade> {
  const { charging, units, guesses, settled, isUser } = bill;
  // The list grows while it is walked, because one guess can lead to the next.
  for (const [key, guess] of guesses) {
    if (settled.has(key)) continue;
    settled.add(key);
    addAll(bill, foundFor(charging, key, guess, isUser));
  }
  return units;
}

/** Charges one step of a path and gives the values it leads to. */
export function chargeStep(
  bill: Bill,
  values: readonly Value[],
  name: string,
  grade: Grade,
  use: Use,
): readonly Value[] {
  if (name !== ANY) chargeLookup(bill, values, name, grade, use);
  else {
    for (const value of values) chargeHeld(bill, value, grade);
    if (values.some(({ kind }) => kind === 'unknown')) chargeGetters(bill, false);
  }
  return values.flatMap((value) => memberValues(bill.charging.world, value, name));
}

/** The text of a function is its code: `new Function(template.toString())`. */
export function chargeSource(bill: Bill, values: readonly Value[], grade: Grade): void {
  for (const value of values) if (isMaker(value)) chargeHeld(bill, value, grade);
}

export function chargeMember(bill: Bill, node: AstNode, grade: Grade, use: Use): void {
  const object = nodeAt(node, 'object');
  if (object === null) return;
  const { world } = bill.charging;
  const name = staticKey(node, 'property') ?? keyOf(world, nodeAt(node, 'property'));
  chargeValue(bill, object, grade, 'base');
  const values = valuesOf(world, object);
  if (name !== null) {
    if (name === 'toString') chargeSource(bill, values, grade);
    if (name === 'hasOwnProperty') chargeNames(bill, values, grade);
    if (use !== 'base' && isSelf(object)) chargeSelf(bill, values, name, grade, use);
    else chargeLookup(bill, values, name, grade, use);
  } else chargeComputed(bill, object, grade, use);
}

/** `object[key]` with a key that is only known at run time. */
export function chargeComputed(bill: Bill, object: AstNode, grade: Grade, use: Use): void {
  for (const value of valuesOf(bill.charging.world, object)) {
    if (value.kind !== 'heirs') chargeAnyMember(bill, value, grade, use);
    else for (const one of value.takers) chargeAnyMember(bill, one, grade, use);
  }
}

/** `this`, or a variable that only stands for it: `const self = this`. */
export function isSelf(object: AstNode): boolean {
  if (object.type === 'ThisExpression') return true;
  const sources = object.type === 'Identifier' ? variableOf(object)?.sources : undefined;
  const source = sources?.length === 1 ? sources[0] : undefined;
  return source?.from === 'value' && source.node.type === 'ThisExpression';
}

/** True when the class of the object decides which of several methods `this.a()` runs. */
function isChoice(
  world: World,
  values: readonly Value[],
  name: string,
  replacing: readonly Definition[],
): boolean {
  const instances = values.filter(isHolder).filter(({ kind }) => kind === 'instance');
  const own = instances.flatMap((one) => membersOf(world, one, name).definitions);
  return instances.length > 0 && new Set([...own, ...replacing]).size > 1;
}

/** `this.a()`, which can also run the `a` of a derived class. */
function chargeSelf(
  bill: Bill,
  values: readonly Value[],
  name: string,
  grade: Grade,
  use: Use,
): void {
  const replacing = replacedIn(bill, values, name);
  const isOpen = replacing.length > 0 && isChoice(bill.charging.world, values, name, replacing);
  chargeLookup(bill, values, name, isOpen ? 'name' : grade, use);
  for (const one of replacing) chargeDefinition(bill, one, isOpen ? 'name' : grade, 'value');
}

/** The members of that name in derived classes. */
const replacedIn = (
  { charging }: Bill,
  values: readonly Value[],
  name: string,
): readonly Definition[] =>
  values
    .filter(isHolder)
    .flatMap((value) => charging.derived.get(value) ?? [])
    .flatMap((holder) => holder.members.get(name) ?? []);
