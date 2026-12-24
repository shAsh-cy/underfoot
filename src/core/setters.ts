import type { AstNode } from './ast.ts';
import { type Bill, charge } from './bill.ts';
import { type Definition, type Heirs, type Holder, isHolder } from './holders.ts';
import { keysOf } from './keys.ts';
import { unitOfCode } from './marks.ts';
import { allMembers, membersOf } from './members.ts';
import type { Grade } from './result.ts';
import { valuesOf } from './values.ts';
import type { World } from './world.ts';

function chargeAccessors(
  bill: Bill,
  definitions: readonly Definition[],
  accessor: 'get' | 'set',
  grade: Grade,
): void {
  for (const one of definitions) {
    if (one.accessor === accessor) charge(bill, unitOfCode(one.value), grade);
  }
}

/** Members that an object has itself. A name of null stands for all of them. */
const ownMembers = ({ members }: Holder, name: string | null): readonly Definition[] =>
  name === null ? [...members.values()].flat() : (members.get(name) ?? []);

/** Worked out once, because much code can write to the same object. */
const SETTERS = new WeakMap<Holder, readonly Definition[]>();

function settersOf(world: World, value: Holder): readonly Definition[] {
  const known = SETTERS.get(value);
  if (known !== undefined) return known;
  const found = allMembers(world, value).filter(({ accessor }) => accessor === 'set');
  SETTERS.set(value, found);
  return found;
}

/** `this.a = 1` can also run the `set a` of a derived class. */
function chargeKnown(bill: Bill, value: Holder | Heirs, name: string | null): void {
  const { world } = bill.charging;
  if (value.kind === 'heirs') {
    for (const one of value.takers) chargeAccessors(bill, ownMembers(one, name), 'set', 'name');
    return;
  }
  const found = name === null ? settersOf(world, value) : membersOf(world, value, name).definitions;
  chargeAccessors(bill, found, 'set', name === null ? 'name' : 'exact');
}

/**
 * Charges the setters that `target[key] = value` can run. When the name is only known at run time,
 * that is any of them.
 */
export function chargeSetters(bill: Bill, target: AstNode, key: AstNode | string | null): void {
  const { world, names } = bill.charging;
  const written = keysOf(world, key) ?? [null];
  const values = valuesOf(world, target);
  const known = values.filter((one) => isHolder(one) || one.kind === 'heirs');
  const isKnown = values.length > 0 && known.length === values.length;
  const isUnknown = values.some(({ kind }) => kind === 'unknown');
  for (const name of written) {
    for (const value of known) chargeKnown(bill, value, name);
    if (name !== null && !isKnown) chargeAccessors(bill, names.named(name, false), 'set', 'name');
    if (name === null && isUnknown) chargeAccessors(bill, names.setters(), 'set', 'name');
  }
}

/** Any getter in the packages can be meant, or any that is written on an object itself. */
export function chargeGetters(bill: Bill, isOwn: boolean): void {
  chargeAccessors(bill, bill.charging.names.getters(isOwn), 'get', 'name');
}

/** `{ ...a }` and `Object.assign(b, a)` run the getters that `a` has itself. */
export function chargeCopiedGetters(bill: Bill, source: AstNode): void {
  const values = valuesOf(bill.charging.world, source);
  if (values.some(({ kind }) => kind === 'unknown')) chargeGetters(bill, true);
  for (const value of values) {
    if (isHolder(value) && value.kind !== 'instance') {
      chargeAccessors(bill, ownMembers(value, null), 'get', 'name');
    }
  }
}
