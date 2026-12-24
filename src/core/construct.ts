import { type AstNode, nodeAt } from './ast.ts';
import { addAll, type Bill, charge, isFirst, openBill } from './bill.ts';
import { hooksOf, PASSIVE_BASES } from './builtins.ts';
import { chargeDefinition, chargeValue } from './charge.ts';
import { chargeMethods } from './handover.ts';
import {
  type Definition,
  type Heirs,
  type Holder,
  isHolder,
  UNKNOWN,
  type Value,
} from './holders.ts';
import { unitOfCode } from './marks.ts';
import { basesOf, dynamicMembers, isMaker, membersOf } from './members.ts';
import type { Grade } from './result.ts';
import { unwrap } from './shapes.ts';
import { valuesOf } from './values.ts';
import { instancesOf, type World } from './world.ts';

/** No real class has as many bases. */
const MOST_BASES = 100;

interface Ancestry {
  /** The class and everything it is derived from, nearest first. */
  readonly makers: readonly Holder[];
  /** The bases that were not read, and that can call methods of the class. */
  readonly outside: readonly Value[];
}

const isOutside = (value: Value): boolean =>
  !isHolder(value) &&
  value.kind !== 'heirs' &&
  !(value.kind === 'builtin' && PASSIVE_BASES.has(value.path));

/** `A.prototype = new Emitter()` for a class that was not read. */
function madeOutside(world: World, { value }: Definition): readonly Value[] {
  const node = unwrap(value);
  const callee = node.type === 'NewExpression' ? nodeAt(node, 'callee') : null;
  return callee === null ? [] : valuesOf(world, callee).filter(isOutside);
}

/** What the instances of a class take members from, whichever way the source says so. */
export function ancestryOf(world: World, maker: Holder): Ancestry {
  const own = instancesOf(world, maker);
  const found = new Set<Value>([own]);
  const makers = new Set<Holder>([maker]);
  const outside: Value[] = own.isOpen ? [UNKNOWN] : [];
  for (const one of found) {
    if (isOutside(one)) outside.push(one);
    if (!isHolder(one) || found.size > MOST_BASES) continue;
    if (one.maker !== null) {
      makers.add(one.maker);
      const prototypes = one.maker.members.get('prototype') ?? [];
      outside.push(...prototypes.flatMap((prototype) => madeOutside(world, prototype)));
    }
    for (const base of basesOf(world, one)) found.add(base);
  }
  return { makers: [...makers], outside };
}

const hooks = (value: Value): ReadonlySet<string> | null =>
  value.kind === 'external' || value.kind === 'builtin' ? hooksOf(value.path) : null;

/** A base class that was not read calls the methods of a derived class, as far as it knows them. */
function chargeHooks(bill: Bill, instance: Holder, outside: readonly Value[]): void {
  const { world } = bill.charging;
  const names = outside.map(hooks);
  if (names.includes(null)) {
    chargeMethods(bill, instance);
    return;
  }
  const known = new Set(names.flatMap((one) => [...(one ?? [])]));
  const found = [...known].flatMap((name) => membersOf(world, instance, name).definitions);
  for (const one of [...found, ...dynamicMembers(world, instance)]) {
    chargeDefinition(bill, one, 'name', 'call');
  }
}

/** Runs one class of a chain. True when its constructor is what runs for the classes below. */
function chargeClass(bill: Bill, maker: Holder, grade: Grade, isConstructed: boolean): boolean {
  const { classInfo, node, members } = maker;
  if (classInfo === null) {
    if (!isConstructed) charge(bill, unitOfCode(node), grade);
    // `A.prototype = Object.create(B.prototype)` says what the instances are.
    for (const { unit } of members.get('prototype') ?? []) charge(bill, unit, grade);
    return true;
  }
  charge(bill, classInfo.unit, grade);
  for (const field of classInfo.fields) charge(bill, field, grade);
  if (!isConstructed) charge(bill, classInfo.construct, grade);
  return isConstructed || classInfo.construct !== null;
}

function chargeChain(bill: Bill, value: Holder, grade: Grade): void {
  const { world } = bill.charging;
  const { makers, outside } = ancestryOf(world, value);
  let isConstructed = false;
  for (const one of makers) isConstructed = chargeClass(bill, one, grade, isConstructed);
  // A function runs the one it is derived from with a call that a compiler can hide.
  if (value.classInfo === null) {
    for (const { node } of makers.slice(1)) charge(bill, unitOfCode(node), 'name');
  }
  if (outside.length === 0) return;
  chargeHooks(bill, instancesOf(world, value), outside);
  for (const one of makers) chargeBase(bill, one);
}

/** `emitter.once()` runs code that was not read, and that can call any method of the class. */
export function chargeOutside(bill: Bill, value: Holder): void {
  const { world } = bill.charging;
  if (value.kind !== 'instance' || value.maker === null) return;
  if (!isFirst(bill, value, 'name', 'call')) return;
  const { outside } = ancestryOf(world, value.maker);
  if (outside.length > 0) chargeHooks(bill, value, outside);
}

const isDerived = (world: World, maker: Holder): boolean => {
  const own = world.instances.get(maker);
  const isWritten = maker.members.has('prototype') || maker.bases.length > 0;
  return isWritten || (own !== undefined && (own.isOpen || own.bases.length > 0));
};

/** A function that is named somewhere can be a class, which shows when it inherits. */
export function chargeFunction(bill: Bill, node: AstNode, grade: Grade): void {
  charge(bill, unitOfCode(node), grade);
  const { world } = bill.charging;
  const holder = world.holders.get(node);
  if (holder !== undefined && isDerived(world, holder)) chargeChain(bill, holder, grade);
}

/** `new this()` can run any class that is derived from this one. Worked out once for all. */
function madeByHeirs({ charging }: Bill, heirs: Heirs): Bill {
  const known = charging.found.get(heirs);
  if (known !== undefined) return known;
  const bill = openBill(charging);
  charging.found.set(heirs, bill);
  chargeConstruct(bill, heirs.takers, 'name');
  return bill;
}

/** `new value()`: the constructor, the fields, and what the base classes run. */
export function chargeConstruct(bill: Bill, values: readonly Value[], grade: Grade): void {
  for (const value of values) if (value.kind === 'heirs') addAll(bill, madeByHeirs(bill, value));
  for (const value of values.filter(isMaker)) {
    const { world } = bill.charging;
    // A class leads to its instances as well.
    if (grade === 'name') bill.made.add(value.kind === 'class' ? value : instancesOf(world, value));
    chargeChain(bill, value, grade);
  }
}

/** `class A extends low.Base {}` without a constructor of its own runs the one of `Base`. */
function chargeBase(bill: Bill, { classInfo }: Holder): void {
  const parent = classInfo === null ? null : nodeAt(classInfo.node, 'superClass');
  if (parent !== null) chargeByMember(bill, parent, valuesOf(bill.charging.world, parent));
}

/** Runs the constructor behind an expression. */
export function chargeMaker(bill: Bill, node: AstNode): void {
  const values = valuesOf(bill.charging.world, node);
  chargeConstruct(bill, values, 'exact');
  chargeByMember(bill, node, values);
}

/** `new codec.Decoder()` can mean any `Decoder` when the codec is not known. */
function chargeByMember(bill: Bill, node: AstNode, values: readonly Value[]): void {
  const callee = unwrap(node);
  if (callee.type !== 'MemberExpression') return;
  if (values.some(({ kind }) => kind === 'unknown')) chargeValue(bill, callee, 'name', 'call');
}
