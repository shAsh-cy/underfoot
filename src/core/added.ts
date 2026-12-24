import { type AstNode, childNodes, isFunction } from './ast.ts';
import { type Bill, charge } from './bill.ts';
import { type Holder, isHolder } from './holders.ts';
import { unitOfCode } from './marks.ts';
import { holdersBehind, isMaker, unitOfMaker } from './members.ts';
import type { FileUnit } from './program.ts';
import { valuesOf } from './values.ts';
import type { World } from './world.ts';

const isWithin = (node: AstNode | null, outer: AstNode): boolean =>
  node !== null && node.start >= outer.start && node.end <= outer.end;

/** True for a function and for everything that a function is written in: `once(() => 1)`. */
function holdsFunction(root: AstNode): boolean {
  const pending = [root];
  for (const node of pending) {
    if (isFunction(node)) return true;
    pending.push(...childNodes(node));
  }
  return false;
}

/** The constructor behind instances, when it stores functions in them that it writes itself. */
function addingConstructor(world: World, instances: Holder): FileUnit | null {
  const { classInfo, node, members, dynamic, copies } = instances;
  const construct = classInfo === null ? unitOfCode(node) : classInfo.construct;
  const body = construct?.info?.node ?? null;
  if (body === null) return null;
  const isAdded = (value: AstNode): boolean =>
    isWithin(value, body) &&
    (holdsFunction(value) ||
      valuesOf(world, value).some((one) => isMaker(one) && isWithin(one.node, body)));
  const stored = [...members.values(), dynamic].flat().map(({ value }) => value);
  return [...stored, ...copies].some(isAdded) ? construct : null;
}

/** Worked out once, because much code reads members of one object in this way. */
const ADDING = new WeakMap<Holder, readonly FileUnit[]>();

function addingConstructors(world: World, instances: Holder): readonly FileUnit[] {
  const known = ADDING.get(instances);
  if (known !== undefined) return known;
  const made = [...holdersBehind(world, instances)]
    .filter(isHolder)
    .filter(({ kind }) => kind === 'instance')
    .flatMap((one) => addingConstructor(world, one) ?? []);
  ADDING.set(instances, made);
  return made;
}

/**
 * Charges the code that decides which methods `value[key]` can give. Reading a member never runs
 * a constructor, so a constructor that only stores data has no part in it.
 */
export function chargeListing(bill: Bill, value: Holder): void {
  if (value.kind !== 'instance') {
    charge(bill, unitOfMaker(value), 'name');
    return;
  }
  charge(bill, value.classInfo?.unit ?? null, 'name');
  for (const one of addingConstructors(bill.charging.world, value)) charge(bill, one, 'name');
}
